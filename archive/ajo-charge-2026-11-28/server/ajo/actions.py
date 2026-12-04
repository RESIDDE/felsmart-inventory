"""Things staff and drivers can do. Each function runs inside one database transaction,
and each one writes a line to the activity log."""
import re

from . import activity, customers
from .auth import check_secret, hash_secret, new_pin, normalise_phone, valid_pin
from .db import AppError, get_settings, one, scalar
from .rules import charge_amount, record_charge
from .timeutil import parse, ts

naira = activity.naira


def get_driver(con, driver_id):
    d = one(con, "SELECT * FROM drivers WHERE id = ?", driver_id)
    if not d:
        raise AppError("Driver not found.", 404)
    return d


def clean(value, label, pattern=None, required=True, max_len=80):
    value = (value or "").strip()
    if required and not value:
        raise AppError(f"{label} is required.")
    if len(value) > max_len:
        raise AppError(f"{label} is too long.")
    if pattern and value and not re.fullmatch(pattern, value):
        raise AppError(f"{label} doesn't look right.")
    return value


# ---------------------------------------------------------------- chargers


def battery(value, label, lo, hi):
    try:
        pct = int(str(value).strip().rstrip("%"))
    except (TypeError, ValueError):
        raise AppError(f"Enter the battery level {label} (a number from {lo} to {hi}).")
    if not lo <= pct <= hi:
        raise AppError(f"The battery level {label} must be between {lo}% and {hi}%.")
    return pct


def start_charge(con, now, charger_id, driver_id, mode, customer_phone=None, customer_name=None, start_pct=None):
    """Crew drivers: mode paid / free / tab. Regular customers: walkin (paid) or reward (free),
    with an optional phone number so their charges count toward a free one.
    start_pct is the car's battery level now; the price is worked out from it when the charge ends."""
    s = get_settings(con)
    start_pct = battery(start_pct, "now", 0, 99)
    charger = one(con, "SELECT * FROM chargers WHERE id = ?", charger_id)
    if not charger:
        raise AppError("Choose a bay.", 404)
    if charger["status"] != "idle":
        raise AppError(f"Bay {charger_id} is {charger['status']}, pick a free bay.")
    driver = customer = None
    if mode in ("walkin", "reward"):
        if customer_phone:
            customer = customers.get_or_create(con, now, customer_phone, customer_name)
            if customers.charging_session(con, customer["id"]):
                raise AppError(f"{customers.label(customer)} is already charging.")
        elif mode == "reward":
            raise AppError("Enter the customer's phone number to use their free charge.")
    else:
        if mode not in ("paid", "free", "tab"):
            raise AppError("Unknown payment type.")
        if not driver_id:
            raise AppError("Choose a driver, or pick Walk-in customer.")
        driver = get_driver(con, driver_id)
        if one(con, "SELECT 1 FROM sessions WHERE driver_id = ? AND ended_at IS NULL", driver_id):
            raise AppError(f"{driver['name']} is already charging.")
    session_id = record_charge(con, driver, mode, now, charger_id, s, customer=customer, start_pct=start_pct)
    con.execute("UPDATE chargers SET status = 'charging', since = ?, note = NULL WHERE id = ?", (ts(now), charger_id))
    return {"session_id": session_id}


def end_charge(con, now, charger_id, end_pct=None):
    """Finish a charge: record the battery level now and work out what it costs."""
    sess = one(con, "SELECT s.*, d.name AS driver, c.name AS cname, c.phone AS cphone FROM sessions s "
                    "LEFT JOIN drivers d ON d.id = s.driver_id LEFT JOIN customers c ON c.id = s.customer_id "
                    "WHERE s.charger_id = ? AND s.ended_at IS NULL", charger_id)
    if not sess:
        raise AppError(f"Nothing is charging on bay {charger_id}.")
    start = sess["start_pct"] or 0
    end_pct = battery(end_pct, "now", start, 100)
    amount = charge_amount(sess["mode"], start, end_pct, sess["rate"])
    con.execute("UPDATE sessions SET ended_at = ?, end_pct = ?, amount = ? WHERE id = ?", (ts(now), end_pct, amount, sess["id"]))
    if sess["mode"] == "tab":
        con.execute("UPDATE tabs SET amount = ? WHERE session_id = ?", (amount, sess["id"]))
    con.execute("UPDATE chargers SET status = 'idle', since = ? WHERE id = ?", (ts(now), charger_id))
    who = sess["driver"] or sess["cname"] or sess["cphone"] or "walk-in customer"
    minutes = int((now - parse(sess["started_at"])).total_seconds() // 60)
    gained = end_pct - start
    money = {"tab": f", {naira(amount)} on Crew Tab", "free": ", free (Free Day)", "reward": ", free (customer reward)"}.get(
        sess["mode"], f", {naira(amount)} to collect")
    activity.log(con, now, "charge.ended",
                 f"Ended the charge on Bay {charger_id} ({who}): {start}% → {end_pct}% (+{gained}%) in {minutes} min{money}",
                 "session", sess["id"])
    return {"ok": True, "who": who, "mode": sess["mode"], "start_pct": start, "end_pct": end_pct, "gained": gained,
            "rate": sess["rate"], "amount": amount, "minutes": minutes}


def set_charger(con, now, charger_id, status, note=None):
    charger = one(con, "SELECT * FROM chargers WHERE id = ?", charger_id)
    if not charger:
        raise AppError("Charger not found.", 404)
    if charger["status"] == "charging":
        raise AppError("End the charge on this bay first.")
    if status not in ("idle", "offline"):
        raise AppError("Unknown charger status.")
    con.execute("UPDATE chargers SET status = ?, since = ?, note = ? WHERE id = ?", (status, ts(now), note, charger_id))
    if status == "offline":
        activity.log(con, now, "bay.offline", f"Bay {charger_id} taken offline" + (f": {note}" if note else ""), "bay", charger_id)
    else:
        activity.log(con, now, "bay.online", f"Bay {charger_id} back online", "bay", charger_id)
    return {"ok": True}


# ---------------------------------------------------------------- Crew Tab


def repay_tab(con, now, tab_id, driver_id=None):
    tab = one(con, "SELECT t.*, d.name FROM tabs t JOIN drivers d ON d.id = t.driver_id WHERE t.id = ?", tab_id)
    if not tab or (driver_id and tab["driver_id"] != driver_id):
        raise AppError("Tab not found.", 404)
    if one(con, "SELECT 1 FROM sessions WHERE id = ? AND ended_at IS NULL", tab["session_id"]):
        raise AppError("This charge is still running. The amount is known once the charge ends.")
    if tab["status"] == "open":
        con.execute("UPDATE tabs SET status = 'repaid', settled_at = ? WHERE id = ?", (ts(now), tab_id))
        con.execute("UPDATE drivers SET tab_clean_days = tab_clean_days + 1 WHERE id = ?", (tab["driver_id"],))
        activity.log(con, now, "tab.repaid", f"{tab['name']} repaid a Crew Tab of {naira(tab['amount'])} on time", "tab", tab_id)
    elif tab["status"] == "overdue":
        con.execute("UPDATE tabs SET status = 'paid_late', settled_at = ? WHERE id = ?", (ts(now), tab_id))
        activity.log(con, now, "tab.paid_late", f"{tab['name']} paid an overdue Crew Tab of {naira(tab['amount'])}", "tab", tab_id)
    else:
        raise AppError("This tab is already settled.")
    return {"ok": True}


def deduct_tab(con, now, tab_id):
    tab = one(con, "SELECT t.*, d.name, c.name AS crew FROM tabs t JOIN drivers d ON d.id = t.driver_id "
                   "JOIN crews c ON c.id = t.crew_id WHERE t.id = ?", tab_id)
    if not tab:
        raise AppError("Tab not found.", 404)
    if tab["status"] != "overdue":
        raise AppError("Only an overdue tab can be taken from the crew pot.")
    con.execute("UPDATE tabs SET status = 'deducted', settled_at = ? WHERE id = ?", (ts(now), tab_id))
    con.execute("UPDATE crews SET pot_free = pot_free - 1 WHERE id = ?", (tab["crew_id"],))
    activity.log(con, now, "tab.deducted",
                 f"{tab['name']}'s overdue tab ({naira(tab['amount'])}) taken from {tab['crew']}'s pot", "tab", tab_id)
    return {"ok": True}


# ---------------------------------------------------------------- drivers and crews


def register_driver(con, now, body):
    name = clean(body.get("name"), "Name")
    phone = normalise_phone(clean(body.get("phone"), "Phone", r"[0-9+ ]{7,16}"))
    if not re.fullmatch(r"0\d{10}", phone):
        raise AppError("Enter an 11-digit phone number, like 0803 123 4567.")
    plate = clean(body.get("plate"), "Plate number", max_len=20).upper()
    area = clean(body.get("area"), "Area", required=False, max_len=40)
    if one(con, "SELECT 1 FROM drivers WHERE phone = ? OR plate = ?", phone, plate):
        raise AppError("A driver with that phone or plate is already registered.")
    # If they were a regular customer before, their customer history stays; from now on the phone
    # number finds them as a driver (customer lookups check drivers first).
    pin = new_pin()
    cur = con.execute("INSERT INTO drivers (name, phone, plate, area, pin_hash, waiting_since, created_at) "
                      "VALUES (?,?,?,?,?,?,?)", (name, phone, plate, area, hash_secret(pin), ts(now), ts(now)))
    activity.log(con, now, "driver.registered", f"Registered {name} ({plate}) and added them to the waiting list",
                 "driver", cur.lastrowid)
    return {"id": cur.lastrowid, "name": name, "phone": phone, "pin": pin}


def reset_driver_pin(con, now, driver_id):
    d = get_driver(con, driver_id)
    pin = new_pin()
    con.execute("UPDATE drivers SET pin_hash = ? WHERE id = ?", (hash_secret(pin), driver_id))
    con.execute("DELETE FROM auth_sessions WHERE kind = 'driver' AND user_id = ?", (driver_id,))
    activity.log(con, now, "driver.pin_reset", f"Reset {d['name']}'s sign-in PIN", "driver", driver_id)
    return {"name": d["name"], "phone": d["phone"], "pin": pin}


def change_driver_pin(con, now, driver_id, body):
    d = get_driver(con, driver_id)
    if not check_secret(body.get("current_pin") or "", d["pin_hash"]):
        raise AppError("Your current PIN is not right.")
    pin = body.get("new_pin") or ""
    if not valid_pin(pin):
        raise AppError("Your new PIN must be 4 digits.")
    con.execute("UPDATE drivers SET pin_hash = ? WHERE id = ?", (hash_secret(pin), driver_id))
    activity.log(con, now, "driver.pin_changed", f"{d['name']} changed their sign-in PIN", "driver", driver_id)
    return {"ok": True}


def create_crew(con, now, body):
    name = clean(body.get("name"), "Crew name", max_len=40)
    if one(con, "SELECT 1 FROM crews WHERE name = ?", name):
        raise AppError("That crew name is taken.")
    cur = con.execute("INSERT INTO crews (name, created_at) VALUES (?,?)", (name, ts(now)))
    activity.log(con, now, "crew.created", f"Created the crew {name}", "crew", cur.lastrowid)
    return {"id": cur.lastrowid}


def _unpaid_tab(con, driver_id):
    return one(con, "SELECT amount, status FROM tabs WHERE driver_id = ? AND status IN ('open', 'overdue') "
                    "ORDER BY taken_at LIMIT 1", driver_id)


def remove_from_crew(con, now, driver_id):
    """Send a crew driver back to the waiting list. The crew keeps its pot; the driver loses their place in line."""
    d = get_driver(con, driver_id)
    if not d["crew_id"]:
        raise AppError(f"{d['name']} isn't in a crew.")
    if _unpaid_tab(con, driver_id):
        raise AppError(f"{d['name']} has an unpaid Crew Tab. Settle it before removing them from the crew.")
    crew = one(con, "SELECT name FROM crews WHERE id = ?", d["crew_id"])
    con.execute("UPDATE drivers SET crew_id = NULL, rotation_pos = NULL, joined_at = NULL, waiting_since = ? WHERE id = ?",
                (ts(now), driver_id))
    activity.log(con, now, "driver.removed", f"Removed {d['name']} from {crew['name']} (back on the waiting list)",
                 "driver", driver_id)
    return {"ok": True, "driver": d["name"], "crew": crew["name"]}


def move_driver(con, now, driver_id, crew_id):
    """Move a driver into another crew that has space (or place them, if they're on the waiting list)."""
    d = get_driver(con, driver_id)
    if not d["crew_id"]:
        return place_driver(con, now, driver_id, crew_id)
    if d["crew_id"] == crew_id:
        raise AppError(f"{d['name']} is already in that crew.")
    if _unpaid_tab(con, driver_id):
        raise AppError(f"{d['name']} has an unpaid Crew Tab. Settle it before moving them.")
    old = scalar(con, "SELECT name FROM crews WHERE id = ?", d["crew_id"])
    con.execute("UPDATE drivers SET crew_id = NULL, rotation_pos = NULL WHERE id = ?", (driver_id,))
    result = place_driver(con, now, driver_id, crew_id, log=False)  # checks the new crew exists and has space
    activity.log(con, now, "driver.moved", f"Moved {d['name']} from {old} to {result['crew']}", "driver", driver_id)
    return result


def place_driver(con, now, driver_id, crew_id, log=True):
    s = get_settings(con)
    driver = get_driver(con, driver_id)
    if driver["crew_id"]:
        raise AppError(f"{driver['name']} is already in a crew.")
    crew = one(con, "SELECT * FROM crews WHERE id = ?", crew_id)
    if not crew:
        raise AppError("Choose a crew.", 404)
    count = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id = ?", crew_id)
    if count >= s["crew_size"]:
        raise AppError(f"{crew['name']} is full.")
    pos = (scalar(con, "SELECT MAX(rotation_pos) FROM drivers WHERE crew_id = ?", crew_id) or 0) + 1
    con.execute("UPDATE drivers SET crew_id = ?, rotation_pos = ?, joined_at = ?, waiting_since = NULL WHERE id = ?",
                (crew_id, pos, ts(now), driver_id))
    if log:
        activity.log(con, now, "driver.placed", f"Added {driver['name']} to {crew['name']}", "driver", driver_id)
    return {"ok": True, "driver": driver["name"], "crew": crew["name"]}
