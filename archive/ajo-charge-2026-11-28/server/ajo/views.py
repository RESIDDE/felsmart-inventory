"""Read models: the JSON each page of the driver app and admin dashboard needs."""
from datetime import timedelta

from . import configure, pricing
from .config import USING_DEMO_ADMIN
from .db import AppError, current_rate, get_settings, one, scalar
from .rules import members, next_in_line, paid_count, rolling_paid, rotation, tab_status, usable_free_day
from .timeutil import day_start, parse, ts, week_start

MODE_LABEL = {"paid": "Paid", "free": "Free Day", "tab": "Crew Tab", "walkin": "Customer", "reward": "Customer reward"}


def initials(name):
    parts = [p for p in name.split() if p]
    return "".join(p[0] for p in parts[:2]).upper()


def short(name):
    parts = name.split()
    return parts[0] + (" " + parts[1][0] + "." if len(parts) > 1 else "")


def nice_day(s):
    return parse(s).strftime("%a %d %b") if s else None


def nice_time(s):
    return parse(s).strftime("%I:%M %p").lstrip("0") if s else None


def season(s, now):
    start = parse(s["launch_start"])
    week = max(1, min(s["season_weeks"], (now - start).days // 7 + 1))
    return {"week": week, "weeks": s["season_weeks"], "launch": now < parse(s["launch_end"]),
            "rate": current_rate(s, now), "ends": parse(s["launch_end"]).strftime("%d %b %Y")}


def free_day_view(fd, s):
    if not fd:
        return None
    return {"id": fd["id"], "left": s["free_day_charges"] - fd["charges_used"], "used": fd["charges_used"],
            "expires": parse(fd["expires_at"]).strftime("%a %d %b"), "in_use_today": fd["used_date"] is not None}


def member_status(con, m, now, s):
    n = rolling_paid(con, m["id"], now)
    new = m["joined_at"] and parse(m["joined_at"]) > now - timedelta(days=7)
    if n >= s["weekly_target"]:
        status = "On track"
    elif new:
        status = "New"
    elif n >= s["weekly_target"] - 5:
        status = "Close"
    else:
        status = "At risk"
    return n, status


def public_settings(s):
    keys = ("launch_rate", "standard_rate", "free_day_charges", "weekly_target", "crew_size",
            "tab_min_members", "tab_limit", "tab_trusted_limit", "trusted_after_days", "suspension_days",
            "max_defaults", "free_day_valid_days", "season_weeks", "customer_reward_every", "customer_reward_expiry_days")
    return {k: s[k] for k in keys}


# ---------------------------------------------------------------- public


def public_info(con, now):
    """What the public website shows: the programme rules and today's prices per 1% of battery."""
    s = get_settings(con)
    return {"settings": public_settings(s), "season": season(s, now), "demo": s.get("demo") == "1",
            "prices": pricing.prices_now(con, now)}


def demo_accounts(con):
    """Sign-in shortcuts shown on the sign-in pages while the sample data is loaded."""
    from .config import DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, DEMO_DRIVER_PIN
    s = get_settings(con)
    if s.get("demo") != "1":
        return {"enabled": False}
    rows = con.execute("SELECT d.name, d.phone, c.name AS crew FROM drivers d LEFT JOIN crews c ON c.id = d.crew_id "
                       "ORDER BY c.name IS NULL, c.name, d.name").fetchall()
    return {"enabled": True, "driver_pin": DEMO_DRIVER_PIN,
            "drivers": [{"name": r["name"], "phone": r["phone"], "crew": r["crew"] or "Waiting list"} for r in rows],
            "admin": {"email": DEMO_ADMIN_EMAIL, "password": DEMO_ADMIN_PASSWORD} if USING_DEMO_ADMIN else None}


# ---------------------------------------------------------------- driver app


def driver_view(con, now, driver_id):
    s = get_settings(con)
    d = one(con, "SELECT d.*, c.name AS crew_name FROM drivers d LEFT JOIN crews c ON c.id = d.crew_id WHERE d.id = ?",
            driver_id)
    out = {"driver": {"id": d["id"], "name": d["name"], "first": d["name"].split()[0], "initials": initials(d["name"]),
                      "plate": d["plate"], "phone": d["phone"], "area": d["area"] or "", "crew": d["crew_name"],
                      "joined": nice_day(d["joined_at"]), "registered": nice_day(d["created_at"])},
           "season": season(s, now),
           "settings": public_settings(s),
           "crew": None}
    out["week"] = {"rolling": rolling_paid(con, d["id"], now), "target": s["weekly_target"],
                   "calendar": paid_count(con, d["id"], week_start(now), now + timedelta(seconds=1))}
    out["free_day"] = free_day_view(usable_free_day(con, d["id"], now, s), s)
    if d["crew_id"]:
        crew = one(con, "SELECT * FROM crews WHERE id = ?", d["crew_id"])
        order = rotation(con, crew["id"])
        rot = []
        for i, m in enumerate(order):
            n, status = member_status(con, m, now, s)
            fd = usable_free_day(con, m["id"], now, s)
            rot.append({"id": m["id"], "name": m["name"], "short": short(m["name"]), "initials": initials(m["name"]),
                        "me": m["id"] == d["id"], "position": i + 1, "rolling": n, "status": status,
                        "has_free_day": fd is not None})
        wk = week_start(now)
        out["crew"] = {
            "id": crew["id"], "name": crew["name"], "members": len(order),
            "pot_free": crew["pot_free"], "pot_progress": crew["pot_progress"], "rate": current_rate(s, now),
            "rotation": rot,
            "my_position": next(r["position"] for r in rot if r["me"]),
            "charges_this_week": scalar(con, "SELECT COUNT(*) FROM sessions WHERE crew_id = ? AND mode IN ('paid','tab') "
                                             "AND started_at >= ?", crew["id"], ts(wk)),
            "free_days_this_week": scalar(con, "SELECT COUNT(*) FROM free_days WHERE crew_id = ? AND granted_at >= ?",
                                          crew["id"], ts(wk)),
            "full": len(order) == s["crew_size"],
        }
    else:
        out["waiting_days"] = (now - parse(d["waiting_since"])).days if d["waiting_since"] else 0

    open_tab = one(con, "SELECT * FROM tabs WHERE driver_id = ? AND status IN ('open','overdue') ORDER BY taken_at LIMIT 1",
                   d["id"])
    hist = con.execute("SELECT * FROM tabs WHERE driver_id = ? ORDER BY taken_at DESC LIMIT 8", (d["id"],)).fetchall()
    out["tab"] = tab_status(con, d, now, s)
    out["tab"]["open"] = None if not open_tab else {
        "id": open_tab["id"], "amount": open_tab["amount"], "status": open_tab["status"],
        "charging": _tab_charging(con, open_tab), "rate": _tab_rate(con, open_tab),
        "taken": parse(open_tab["taken_at"]).strftime("%a %d %b, ") + nice_time(open_tab["taken_at"]),
        "due": open_tab["due_at"], "seconds_left": max(0, int((parse(open_tab["due_at"]) - now).total_seconds()))}
    out["tab"]["history"] = [{"id": t["id"], "day": nice_day(t["taken_at"]), "amount": t["amount"], "status": t["status"],
                              "charging": _tab_charging(con, t), "settled": nice_time(t["settled_at"])} for t in hist]
    out["price"] = pricing.price_at(con, "driver", now)

    days = []
    for i in range(6, -1, -1):
        d0 = day_start(now) - timedelta(days=i)
        r = one(con, "SELECT COALESCE(SUM(CASE WHEN mode IN ('paid','tab') THEN 1 ELSE 0 END), 0) AS paid, "
                     "COALESCE(SUM(CASE WHEN mode = 'free' THEN 1 ELSE 0 END), 0) AS free "
                     "FROM sessions WHERE driver_id = ? AND started_at >= ? AND started_at < ?",
                d["id"], ts(d0), ts(d0 + timedelta(days=1)))
        days.append({"label": d0.strftime("%a")[0], "day": d0.strftime("%a"), "paid": r["paid"], "free": r["free"],
                     "today": i == 0})
    out["days"] = days

    charges = con.execute("SELECT * FROM sessions WHERE driver_id = ? ORDER BY started_at DESC LIMIT 12",
                          (d["id"],)).fetchall()
    out["charges"] = [{"id": c["id"], "day": nice_day(c["started_at"]), "time": nice_time(c["started_at"]),
                       "bay": c["charger_id"], "mode": c["mode"], "label": MODE_LABEL[c["mode"]], "amount": c["amount"],
                       "minutes": int(((parse(c["ended_at"]) if c["ended_at"] else now)
                                       - parse(c["started_at"])).total_seconds() // 60),
                       **charge_battery(c), "live": c["ended_at"] is None} for c in charges]
    return out


def charge_battery(c):
    """Battery levels and price per 1% for one charge row (end and gained are None while it is charging)."""
    gained = c["end_pct"] - c["start_pct"] if c["end_pct"] is not None and c["start_pct"] is not None else None
    return {"start_pct": c["start_pct"], "end_pct": c["end_pct"], "gained": gained,
            "rate": 0 if c["mode"] in ("free", "reward") else c["rate"]}


def _tab_charging(con, tab):
    """True while the charge behind a Crew Tab is still running, so its amount isn't known yet."""
    return one(con, "SELECT 1 FROM sessions WHERE id = ? AND ended_at IS NULL", tab["session_id"]) is not None


def _tab_rate(con, tab):
    return scalar(con, "SELECT rate FROM sessions WHERE id = ?", tab["session_id"])


# ---------------------------------------------------------------- admin dashboard


def _bays(con, now):
    bays = []
    for c in con.execute("SELECT * FROM chargers ORDER BY id"):
        b = {"id": c["id"], "status": c["status"], "note": c["note"],
             "minutes": int((now - parse(c["since"])).total_seconds() // 60) if c["since"] else None}
        if c["status"] == "charging":
            sess = one(con, "SELECT s.*, d.name, cu.name AS cname, cu.phone AS cphone FROM sessions s "
                            "LEFT JOIN drivers d ON d.id = s.driver_id LEFT JOIN customers cu ON cu.id = s.customer_id "
                            "WHERE s.charger_id = ? AND s.ended_at IS NULL", c["id"])
            if sess:
                b["driver"] = (short(sess["name"]) if sess["name"] else short(sess["cname"]) if sess["cname"]
                               else sess["cphone"] or "Walk-in")
                b["mode"] = sess["mode"]
                b["minutes"] = int((now - parse(sess["started_at"])).total_seconds() // 60)
                b["start_pct"] = sess["start_pct"]
                b["rate"] = 0 if sess["mode"] in ("free", "reward") else sess["rate"]
        bays.append(b)
    return bays


def _forming_crews(con, s):
    rows = con.execute("SELECT c.*, (SELECT COUNT(*) FROM drivers d WHERE d.crew_id = c.id) AS n "
                       "FROM crews c ORDER BY c.id").fetchall()
    return [c for c in rows if c["n"] < s["crew_size"]]


def _kpis(con, now, s):
    today, wk = day_start(now), week_start(now)
    later = ts(now + timedelta(seconds=1))
    charges_today = scalar(con, "SELECT COUNT(*) FROM sessions WHERE started_at >= ? AND started_at < ?", ts(today), later)
    last_week_same = scalar(con, "SELECT COUNT(*) FROM sessions WHERE started_at >= ? AND started_at < ?",
                            ts(today - timedelta(days=7)), ts(now - timedelta(days=7)))
    week_counts = {r["mode"]: r["n"] for r in con.execute(
        "SELECT mode, COUNT(*) AS n FROM sessions WHERE started_at >= ? GROUP BY mode", (ts(wk),))}
    crew_charges = sum(week_counts.get(k, 0) for k in ("paid", "tab", "free"))
    free_week = week_counts.get("free", 0)

    # how busy the chargers have been today (minutes in use / minutes available)
    elapsed = max(1, (now - today).total_seconds() / 60)
    total_bays = scalar(con, "SELECT COUNT(*) FROM chargers")
    online = scalar(con, "SELECT COUNT(*) FROM chargers WHERE status != 'offline'") or 1
    used = 0
    for r in con.execute("SELECT started_at, ended_at FROM sessions WHERE (ended_at IS NULL OR ended_at > ?) "
                         "AND started_at < ?", (ts(today), later)):
        a = max(parse(r["started_at"]), today)
        b = parse(r["ended_at"]) if r["ended_at"] else now
        used += max(0, (min(b, now) - a).total_seconds() / 60)
    busy = round(100 * used / (online * elapsed))

    tabs_today = one(con, "SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS amt FROM tabs WHERE taken_at >= ?", ts(today))
    settled = {r["status"]: r["n"] for r in con.execute(
        "SELECT status, COUNT(*) AS n FROM tabs WHERE taken_at >= ? AND status != 'open' GROUP BY status",
        (ts(today - timedelta(days=30)),))}
    total_settled = sum(settled.values())
    on_time = round(100 * settled.get("repaid", 0) / total_settled) if total_settled else 100

    crews_n = scalar(con, "SELECT COUNT(*) FROM crews")
    drivers_in_crews = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id IS NOT NULL")
    forming = _forming_crews(con, s)

    change = None if not last_week_same else round(100 * (charges_today - last_week_same) / last_week_same)
    return [
        {"key": "charges", "label": "Charges today", "value": str(charges_today),
         "sub": f"Same time last week: {last_week_same}" if change is None
         else f"{'Up' if change >= 0 else 'Down'} {abs(change)}% on last {now.strftime('%A')}",
         "trend": None if change is None else ("up" if change >= 0 else "down")},
        {"key": "busy", "label": "Chargers busy today", "value": f"{busy}%", "sub": f"{online} of {total_bays} bays online"},
        {"key": "crews", "label": "Crews", "value": str(crews_n), "sub": f"{drivers_in_crews} drivers · {len(forming)} not full"},
        {"key": "free", "label": "Free charges this week", "value": str(free_week),
         "sub": f"{round(100 * free_week / crew_charges) if crew_charges else 0}% of crew charges"},
        {"key": "tabs", "label": "Crew Tabs today", "value": str(tabs_today["n"]),
         "sub": "₦{:,} on credit".format(tabs_today["amt"])},
        {"key": "ontime", "label": "Tabs repaid on time", "value": f"{on_time}%", "sub": "Last 30 days"},
    ]


def _alerts(con, now, s):
    alerts = []
    for t in con.execute("SELECT t.*, d.name, c.name AS crew FROM tabs t JOIN drivers d ON d.id = t.driver_id "
                         "JOIN crews c ON c.id = t.crew_id WHERE t.status = 'overdue' ORDER BY t.taken_at"):
        alerts.append({"id": f"tab-{t['id']}", "kind": "Overdue", "level": "bad", "title": f"{short(t['name'])} · {t['crew']}",
                       "detail": "₦{:,} tab not repaid by 11:59 pm on {}. Crew Tab is paused for {} days.".format(
                           t["amount"], parse(t["due_at"]).strftime("%a %d %b"), s["suspension_days"]),
                       "actions": [{"label": "Deduct from crew pot", "post": f"/api/admin/tabs/{t['id']}/deduct", "primary": True},
                                   {"label": "Mark paid late", "post": f"/api/admin/tabs/{t['id']}/repay"}]})
    for c in con.execute("SELECT * FROM chargers WHERE status = 'offline'"):
        alerts.append({"id": f"bay-{c['id']}", "kind": "Charger", "level": "info", "title": f"Bay {c['id']} offline",
                       "detail": (c["note"] or "No note") + (f" · since {nice_time(c['since'])}" if c["since"] else ""),
                       "actions": [{"label": "Bring back online", "post": f"/api/admin/chargers/{c['id']}/status",
                                    "body": {"status": "idle"}, "primary": True}]})
    for c in con.execute("SELECT * FROM crews ORDER BY id").fetchall():
        for m in members(con, c["id"]):
            n, status = member_status(con, m, now, s)
            if status == "At risk":
                alerts.append({"id": f"risk-{m['id']}", "kind": "At risk", "level": "warn",
                               "title": f"{short(m['name'])} · {c['name']}",
                               "detail": f"{n} of {s['weekly_target']} paid charges in the last 7 days, so they get "
                                         f"skipped for their Free Day. Phone {m['phone']}.",
                               "actions": []})
    waiting_n = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id IS NULL")
    for c in _forming_crews(con, s):
        alerts.append({"id": f"crew-{c['id']}", "kind": "Crew", "level": "good",
                       "title": f"{c['name']} has {c['n']} of {s['crew_size']}",
                       "detail": f"{s['crew_size'] - c['n']} open spots. {waiting_n} drivers on the waiting list.",
                       "actions": [], "link": "/drivers?view=waiting"})
    return alerts


def _crew_summary(con, c, now, s, with_members=False):
    ms = members(con, c["id"])
    nxt = next_in_line(con, c["id"], now, s)
    open_tabs = scalar(con, "SELECT COUNT(*) FROM tabs WHERE crew_id = ? AND status = 'open'", c["id"])
    overdue = scalar(con, "SELECT COUNT(*) FROM tabs WHERE crew_id = ? AND status = 'overdue'", c["id"])
    ready = [short(m["name"]) for m in ms if usable_free_day(con, m["id"], now, s)]
    if overdue:
        status, level = "Tab overdue", "warn"
    elif len(ms) < s["crew_size"]:
        status, level = "Forming", "neutral"
    else:
        status, level = "On track", "good"
    row = {
        "id": c["id"], "name": c["name"], "members": len(ms), "size": s["crew_size"],
        "paid_week": scalar(con, "SELECT COUNT(*) FROM sessions WHERE crew_id = ? AND mode IN ('paid','tab') "
                                 "AND started_at >= ?", c["id"], ts(week_start(now))),
        "pot_free": c["pot_free"], "pot_progress": c["pot_progress"], "rate": current_rate(s, now),
        "free_days_total": scalar(con, "SELECT COUNT(*) FROM free_days WHERE crew_id = ?", c["id"]),
        "ready": ready, "next_up": short(nxt["name"]) if nxt else None,
        "tab_open": len(ms) >= s["tab_min_members"], "open_tabs": open_tabs, "overdue_tabs": overdue,
        "status": status, "level": level, "since": nice_day(c["created_at"]),
    }
    if with_members:
        row["members_list"] = []
        for i, m in enumerate(rotation(con, c["id"])):
            n, st = member_status(con, m, now, s)
            row["members_list"].append({"id": m["id"], "name": m["name"], "initials": initials(m["name"]),
                                        "position": i + 1, "rolling": n, "status": st, "phone": m["phone"],
                                        "has_free_day": usable_free_day(con, m["id"], now, s) is not None,
                                        "owes": _owes(con, m["id"])})
    return row


def _header(s, now):
    return {"now": now.strftime("%A, %d %B %Y · ") + now.strftime("%I:%M %p").lstrip("0"), "season": season(s, now)}


def _overview_charts(con, now, s, bays):
    """Data for the overview's chart cards."""
    today = day_start(now)

    # Every charge started in the last 24 hours, by payment type and time of day.
    marks = []
    for r in con.execute("SELECT mode, started_at FROM sessions WHERE started_at >= ? AND started_at <= ?",
                         (ts(now - timedelta(hours=24)), ts(now))):
        t = parse(r["started_at"])
        marks.append({"mode": r["mode"], "hour": round(t.hour + t.minute / 60, 2)})

    # Bays in use at half past each hour, today so far and yesterday.
    def in_use_at(t):
        return scalar(con, "SELECT COUNT(*) FROM sessions WHERE started_at <= ? AND (ended_at IS NULL OR ended_at > ?)",
                      ts(t), ts(t))
    hours = [timedelta(hours=h, minutes=30) for h in range(24)]
    load_today = [in_use_at(today + h) for h in hours if today + h <= now]
    load_yday = [in_use_at(today - timedelta(days=1) + h) for h in hours]
    same_time_yday = in_use_at(now - timedelta(days=1))

    # Crew Tabs taken each day for the last 7 days.
    tab_days = []
    for i in range(6, -1, -1):
        d0 = today - timedelta(days=i)
        r = one(con, "SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN status = 'repaid' THEN 1 ELSE 0 END), 0) AS ok "
                     "FROM tabs WHERE taken_at >= ? AND taken_at < ?", ts(d0), ts(d0 + timedelta(days=1)))
        tab_days.append({"label": d0.strftime("%a")[0], "day": d0.strftime("%a %d"), "taken": r["n"],
                         "on_time": r["ok"], "today": i == 0})

    # Crew health: share of crew drivers at the weekly target, now and a week ago.
    crew_drivers = con.execute("SELECT * FROM drivers WHERE crew_id IS NOT NULL").fetchall()
    on_now = sum(1 for m in crew_drivers if rolling_paid(con, m["id"], now) >= s["weekly_target"])
    week_ago = now - timedelta(days=7)
    then = [m for m in crew_drivers if m["joined_at"] and parse(m["joined_at"]) <= week_ago - timedelta(days=7)]
    on_then = sum(1 for m in then if paid_count(con, m["id"], week_ago - timedelta(days=7),
                                                week_ago + timedelta(seconds=1)) >= s["weekly_target"])
    score = round(100 * on_now / len(crew_drivers)) if crew_drivers else 0
    prev = round(100 * on_then / len(then)) if then else None
    free_week = scalar(con, "SELECT COUNT(*) FROM free_days WHERE granted_at >= ?", ts(week_start(now)))

    in_use = sum(1 for b in bays if b["status"] == "charging")
    online = sum(1 for b in bays if b["status"] != "offline")
    return {
        "activity": {"marks": marks, "total": len(marks),
                     "today": scalar(con, "SELECT COUNT(*) FROM sessions WHERE started_at >= ?", ts(today))},
        "load": {"today": load_today, "yesterday": load_yday, "in_use": in_use, "online": online,
                 "total": len(bays), "same_time_yesterday": same_time_yday},
        "tabs": {"days": tab_days},
        "health": {"score": score, "previous": prev, "on_target": on_now, "drivers": len(crew_drivers),
                   "free_days_week": free_week},
        "station": {"pct": round(100 * in_use / online) if online else 0, "in_use": in_use, "online": online,
                    "offline": len(bays) - online},
    }


def admin_overview(con, now):
    s = get_settings(con)
    crews = [_crew_summary(con, c, now, s) for c in con.execute("SELECT * FROM crews ORDER BY id").fetchall()]
    bays = _bays(con, now)
    return {**_header(s, now), "kpis": _kpis(con, now, s), "bays": bays, "alerts": _alerts(con, now, s),
            "crews": crews, "charts": _overview_charts(con, now, s, bays), "settings": public_settings(s)}


def admin_chargers(con, now):
    s = get_settings(con)
    roster = []
    for d in con.execute("SELECT d.*, c.name AS crew FROM drivers d LEFT JOIN crews c ON c.id = d.crew_id "
                         "ORDER BY c.name IS NULL, c.name, d.name").fetchall():
        roster.append({"id": d["id"], "name": d["name"], "crew": d["crew"] or "Waiting list",
                       "free_day": usable_free_day(con, d["id"], now, s) is not None,
                       "tab": tab_status(con, d, now, s)["allowed"],
                       "charging": one(con, "SELECT 1 FROM sessions WHERE driver_id = ? AND ended_at IS NULL", d["id"])
                       is not None})
    return {**_header(s, now), "bays": _bays(con, now), "roster": roster, "price": pricing.prices_now(con, now)}


def _owes(con, driver_id):
    """Unpaid Crew Tab total for a driver (0 if none)."""
    return scalar(con, "SELECT COALESCE(SUM(amount), 0) FROM tabs WHERE driver_id = ? AND status IN ('open', 'overdue')",
                  driver_id)


def _waiting_list(con, now):
    return [{"id": w["id"], "name": w["name"], "area": w["area"] or "",
             "days": (now - parse(w["waiting_since"])).days if w["waiting_since"] else 0}
            for w in con.execute("SELECT * FROM drivers WHERE crew_id IS NULL ORDER BY waiting_since").fetchall()]


def admin_crews(con, now):
    s = get_settings(con)
    crews = [_crew_summary(con, c, now, s, with_members=True)
             for c in con.execute("SELECT * FROM crews ORDER BY id").fetchall()]
    return {**_header(s, now), "crews": crews, "waiting": _waiting_list(con, now), "settings": public_settings(s)}


def admin_tabs(con, now):
    s = get_settings(con)
    today = day_start(now)
    tabs = []
    for t in con.execute("SELECT t.*, d.name, d.phone, d.tab_clean_days, c.name AS crew FROM tabs t "
                         "JOIN drivers d ON d.id = t.driver_id JOIN crews c ON c.id = t.crew_id "
                         "WHERE t.taken_at >= ? OR t.status IN ('open', 'overdue') ORDER BY t.taken_at DESC",
                         (ts(today - timedelta(days=6)),)):
        tabs.append({"id": t["id"], "driver": t["name"], "phone": t["phone"], "crew": t["crew"], "amount": t["amount"],
                     "charging": _tab_charging(con, t), "day": nice_day(t["taken_at"]), "time": nice_time(t["taken_at"]),
                     "today": parse(t["taken_at"]) >= today, "clean_days": t["tab_clean_days"],
                     "status": t["status"], "settled": nice_time(t["settled_at"])})
    ledger = one(con, "SELECT COALESCE(SUM(amount),0) AS out_, "
                      "COALESCE(SUM(CASE WHEN status IN ('repaid','paid_late') THEN amount END),0) AS back, "
                      "COALESCE(SUM(CASE WHEN status = 'open' THEN amount END),0) AS open_ "
                      "FROM tabs WHERE taken_at >= ?", ts(today))
    overdue_amt = scalar(con, "SELECT COALESCE(SUM(amount),0) FROM tabs WHERE status = 'overdue'")
    return {**_header(s, now), "tabs": tabs,
            "ledger": {"out": ledger["out_"], "back": ledger["back"], "open": ledger["open_"], "overdue": overdue_amt},
            "settings": public_settings(s)}


def admin_drivers(con, now):
    s = get_settings(con)
    rows = []
    for d in con.execute("SELECT d.*, c.name AS crew FROM drivers d LEFT JOIN crews c ON c.id = d.crew_id "
                         "ORDER BY c.name IS NULL, c.name, d.name").fetchall():
        if d["crew_id"]:
            n, status = member_status(con, d, now, s)
        else:
            n, status = rolling_paid(con, d["id"], now), "Waiting"
        suspended = d["tab_suspended_until"] and parse(d["tab_suspended_until"]) > now
        rows.append({"id": d["id"], "name": d["name"], "initials": initials(d["name"]), "phone": d["phone"],
                     "plate": d["plate"], "area": d["area"] or "", "crew": d["crew"], "crew_id": d["crew_id"],
                     "rolling": n, "status": status,
                     "has_free_day": usable_free_day(con, d["id"], now, s) is not None,
                     "waiting_days": (now - parse(d["waiting_since"])).days if d["waiting_since"] and not d["crew_id"] else None,
                     "tab": {"clean_days": d["tab_clean_days"], "defaults": d["tab_defaults"],
                             "closed": d["tab_defaults"] >= s["max_defaults"],
                             "paused_until": nice_day(d["tab_suspended_until"]) if suspended else None},
                     "registered": nice_day(d["created_at"]), "owes": _owes(con, d["id"]),
                     "crew_size": scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id = ?", d["crew_id"])
                     if d["crew_id"] else None})
    open_crews = [{"id": c["id"], "name": c["name"], "members": c["n"]} for c in _forming_crews(con, s)]
    return {**_header(s, now), "drivers": rows, "open_crews": open_crews, "settings": public_settings(s)}


def scan_view(con, now, driver_id):
    """Everything the attendant needs after scanning a driver's QR code, and what to do next."""
    s = get_settings(con)
    d = one(con, "SELECT d.*, c.name AS crew_name FROM drivers d LEFT JOIN crews c ON c.id = d.crew_id WHERE d.id = ?",
            driver_id)
    if not d:
        raise AppError("Driver not found.", 404)

    sess = one(con, "SELECT * FROM sessions WHERE driver_id = ? AND ended_at IS NULL", driver_id)
    charging = None if not sess else {
        "bay": sess["charger_id"], "mode": sess["mode"], "label": MODE_LABEL[sess["mode"]],
        "minutes": int((now - parse(sess["started_at"])).total_seconds() // 60),
        "start_pct": sess["start_pct"], "rate": 0 if sess["mode"] == "free" else sess["rate"]}
    fd = free_day_view(usable_free_day(con, driver_id, now, s), s)
    tab = tab_status(con, d, now, s)
    owed = [{"id": t["id"], "amount": t["amount"], "status": t["status"], "day": nice_day(t["taken_at"]),
             "charging": _tab_charging(con, t)}
            for t in con.execute("SELECT * FROM tabs WHERE driver_id = ? AND status IN ('open', 'overdue') "
                                 "ORDER BY taken_at", (driver_id,))]
    state = "charging" if charging else "free" if fd else "paid"
    return {
        "driver": {"id": d["id"], "name": d["name"], "initials": initials(d["name"]), "plate": d["plate"],
                   "phone": d["phone"], "crew": d["crew_name"]},
        "state": state,
        "charging": charging,
        "free_day": fd,
        "tab": {"allowed": tab["allowed"], "reason": tab["reason"]},
        "owed": owed,
        "price": pricing.price_at(con, "driver", now),
        "week": {"rolling": rolling_paid(con, driver_id, now), "target": s["weekly_target"]},
        "idle_bays": [r["id"] for r in con.execute("SELECT id FROM chargers WHERE status = 'idle' ORDER BY id")],
    }


def admin_settings(con, now):
    s = get_settings(con)
    return {**_header(s, now), "settings": public_settings(s), "rules": configure.rules_view(s),
            "prices": pricing.prices_view(con, now), "company": configure.company(con), "demo": s.get("demo") == "1",
            "launch_start": nice_day(s["launch_start"]), "launch_end": nice_day(s["launch_end"])}
