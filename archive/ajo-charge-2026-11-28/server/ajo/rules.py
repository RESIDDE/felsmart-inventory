"""The Ajo Charge rules: crew pot, Free Charge Days, weekly target and Crew Tab."""
from datetime import timedelta

from . import activity
from .db import AppError, current_rate, get_settings, one, scalar
from .pricing import price_at
from .timeutil import day_start, end_of_day, parse, ts, week_start

MODE_WORDS = {"paid": "a paid charge", "free": "a Free Day charge", "tab": "a Crew Tab charge",
              "walkin": "a paid charge", "reward": "a free reward charge"}


def paid_count(con, driver_id, start, end):
    return scalar(con,
                  "SELECT COUNT(*) FROM sessions WHERE driver_id = ? AND mode IN ('paid','tab') "
                  "AND started_at >= ? AND started_at < ?", driver_id, ts(start), ts(end))


def rolling_paid(con, driver_id, now):
    return paid_count(con, driver_id, now - timedelta(days=7), now + timedelta(seconds=1))


def members(con, crew_id):
    return con.execute("SELECT * FROM drivers WHERE crew_id = ? ORDER BY rotation_pos", (crew_id,)).fetchall()


def rotation(con, crew_id):
    """Turn order: whoever has waited longest since their last Free Day goes first."""
    return con.execute(
        "SELECT * FROM drivers WHERE crew_id = ? "
        "ORDER BY (last_free_at IS NOT NULL), last_free_at, rotation_pos", (crew_id,)).fetchall()


def usable_free_day(con, driver_id, now, s):
    return one(con,
               "SELECT * FROM free_days WHERE driver_id = ? AND charges_used < ? AND expires_at > ? "
               "AND (used_date IS NULL OR used_date = ?) ORDER BY granted_at LIMIT 1",
               driver_id, s["free_day_charges"], ts(now), now.date().isoformat())


def next_in_line(con, crew_id, now, s):
    """The driver who would get the next Free Day, or None if nobody qualifies yet."""
    for d in rotation(con, crew_id):
        if usable_free_day(con, d["id"], now, s):
            continue
        if rolling_paid(con, d["id"], now) >= s["weekly_target"]:
            return d
    return None


def try_grant(con, crew_id, now, s):
    """Hand out Free Days while the pot holds enough free charges and someone is eligible."""
    granted = []
    while True:
        crew = one(con, "SELECT * FROM crews WHERE id = ?", crew_id)
        if crew["pot_free"] < s["free_day_charges"]:
            break
        winner = next_in_line(con, crew_id, now, s)
        if winner is None:
            break  # nobody eligible yet: the free charges stay in the pot
        con.execute("INSERT INTO free_days (crew_id, driver_id, source, granted_at, expires_at) VALUES (?,?,?,?,?)",
                    (crew_id, winner["id"], "pot", ts(now), ts(now + timedelta(days=s["free_day_valid_days"]))))
        con.execute("UPDATE crews SET pot_free = pot_free - ? WHERE id = ?", (s["free_day_charges"], crew_id))
        con.execute("UPDATE drivers SET last_free_at = ? WHERE id = ?", (ts(now), winner["id"]))
        crew_name = scalar(con, "SELECT name FROM crews WHERE id = ?", crew_id)
        activity.log(con, now, "freeday.granted", f"Free Charge Day given to {winner['name']} ({crew_name})",
                     "driver", winner["id"], actor="System")
        granted.append(winner["name"])
    return granted


def add_to_pot(con, crew_id, now, s):
    crew = one(con, "SELECT * FROM crews WHERE id = ?", crew_id)
    progress, free = crew["pot_progress"] + 1, crew["pot_free"]
    rate = current_rate(s, now)
    while progress >= rate:
        progress -= rate
        free += 1
    con.execute("UPDATE crews SET pot_progress = ?, pot_free = ? WHERE id = ?", (progress, free, crew_id))
    try_grant(con, crew_id, now, s)


def tab_status(con, driver, now, s):
    used_today = scalar(con, "SELECT COUNT(*) FROM tabs WHERE driver_id = ? AND taken_at >= ?",
                        driver["id"], ts(day_start(now)))
    limit = s["tab_trusted_limit"] if driver["tab_clean_days"] >= s["trusted_after_days"] else s["tab_limit"]
    info = {"allowed": False, "reason": "", "limit": limit, "used_today": used_today,
            "clean_days": driver["tab_clean_days"], "trusted_after_days": s["trusted_after_days"],
            "defaults": driver["tab_defaults"], "suspended_until": driver["tab_suspended_until"]}
    if not driver["crew_id"]:
        info["reason"] = "Join a crew to use Crew Tab."
    elif scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id = ?", driver["crew_id"]) < s["tab_min_members"]:
        info["reason"] = f"Crew Tab opens when your crew has {s['tab_min_members']} members."
    elif driver["tab_defaults"] >= s["max_defaults"]:
        info["reason"] = "Crew Tab is closed after a second missed repayment."
    elif driver["tab_suspended_until"] and parse(driver["tab_suspended_until"]) > now:
        info["reason"] = "Crew Tab is paused until " + parse(driver["tab_suspended_until"]).strftime("%d %b") + "."
    elif scalar(con, "SELECT COUNT(*) FROM tabs WHERE driver_id = ? AND status IN ('open','overdue') AND taken_at < ?",
                driver["id"], ts(day_start(now))):
        info["reason"] = "Clear your earlier tab first."
    elif used_today >= limit:
        info["reason"] = "You've used today's Crew Tab limit."
    else:
        info["allowed"] = True
    return info


def charge_amount(mode, start_pct, end_pct, rate):
    """What a finished charge costs: battery % gained x price per 1%. Free charges cost nothing."""
    if mode in ("free", "reward") or start_pct is None or end_pct is None:
        return 0
    return max(0, end_pct - start_pct) * rate


def record_charge(con, driver, mode, at, charger_id, s, ended_at=None, customer=None, start_pct=0, end_pct=None):
    """Write one charge and apply every rule that follows from it.

    Crew drivers: paid / free / tab. Regular customers: walkin (paid) / reward (their free charge).
    A walk-in with no customer is an anonymous paying customer. The amount is worked out when the
    charge ends (from the battery %); a charge recorded with its end already known gets it straight away."""
    from . import customers as cust  # customers imports pricing, which this module also uses
    crew_id = driver["crew_id"] if driver else None
    rate = price_at(con, "driver" if driver else "customer", at)
    if mode == "free":
        fd = usable_free_day(con, driver["id"], at, s)
        if not fd:
            raise AppError(f"{driver['name']} has no Free Charge Day available right now.")
        con.execute("UPDATE free_days SET charges_used = charges_used + 1, used_date = ? WHERE id = ?",
                    (at.date().isoformat(), fd["id"]))
    elif mode == "tab":
        info = tab_status(con, driver, at, s)
        if not info["allowed"]:
            raise AppError(info["reason"])
    elif mode == "reward":
        if not customer or not cust.usable_reward(con, customer["id"], at):
            raise AppError("This customer has no free charge available.")
    amount = charge_amount(mode, start_pct, end_pct, rate) if ended_at else 0
    cur = con.execute(
        "INSERT INTO sessions (charger_id, driver_id, crew_id, customer_id, mode, start_pct, end_pct, rate, amount, "
        "started_at, ended_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (charger_id, driver["id"] if driver else None, crew_id, customer["id"] if customer else None, mode,
         start_pct, end_pct if ended_at else None, rate, amount, ts(at), ts(ended_at) if ended_at else None))
    session_id = cur.lastrowid
    who = driver["name"] if driver else cust.label(customer) if customer else "a walk-in customer"
    rate_note = "" if mode in ("free", "reward") else f", {activity.naira(rate)} per 1%"
    activity.log(con, at, "charge.started",
                 f"Started {MODE_WORDS[mode]} for {who} on Bay {charger_id} at {start_pct}% battery{rate_note}",
                 "session", session_id)
    if mode == "tab":
        con.execute("INSERT INTO tabs (driver_id, crew_id, session_id, amount, taken_at, due_at, status) "
                    "VALUES (?,?,?,?,?,?, 'open')",
                    (driver["id"], crew_id, session_id, amount, ts(at), ts(end_of_day(at))))
    if mode in ("paid", "tab") and crew_id:
        add_to_pot(con, crew_id, at, s)
    if customer and mode == "walkin":
        cust.add_stamp(con, customer, at, s)
    if customer and mode == "reward":
        cust.use_reward(con, customer, at, session_id)
    return session_id


def sweep(con, now, s=None):
    """Midnight jobs: mark unpaid tabs overdue and award the Full Crew Bonus for last week."""
    s = s or get_settings(con)
    for tab in con.execute("SELECT t.*, d.name FROM tabs t JOIN drivers d ON d.id = t.driver_id "
                           "WHERE t.status = 'open' AND t.due_at < ?", (ts(now),)).fetchall():
        con.execute("UPDATE tabs SET status = 'overdue' WHERE id = ?", (tab["id"],))
        activity.log(con, parse(tab["due_at"]), "tab.overdue",
                     f"{tab['name']}'s Crew Tab of {activity.naira(tab['amount'])} was not repaid by midnight",
                     "tab", tab["id"], actor="System")
        con.execute("UPDATE drivers SET tab_defaults = tab_defaults + 1, tab_clean_days = 0, tab_suspended_until = ? "
                    "WHERE id = ?", (ts(day_start(now) + timedelta(days=s["suspension_days"])), tab["driver_id"]))
    prev = week_start(now) - timedelta(days=7)
    for crew in con.execute("SELECT * FROM crews WHERE created_at < ?", (ts(week_start(now)),)).fetchall():
        if one(con, "SELECT 1 FROM week_checks WHERE crew_id = ? AND week_start = ?", crew["id"], ts(prev)):
            continue
        ms = members(con, crew["id"])
        awarded = len(ms) == s["crew_size"] and all(
            paid_count(con, m["id"], prev, prev + timedelta(days=7)) >= s["weekly_target"] for m in ms)
        con.execute("INSERT INTO week_checks VALUES (?,?,?)", (crew["id"], ts(prev), 1 if awarded else 0))
        if awarded:
            con.execute("UPDATE crews SET pot_free = pot_free + ? WHERE id = ?", (s["free_day_charges"], crew["id"]))
            activity.log(con, now, "crew.bonus", f"{crew['name']} earned the Full Crew Bonus", "crew", crew["id"],
                         actor="System")
            try_grant(con, crew["id"], now, s)
