"""Regular customers (not crew drivers): identified by phone number, they earn a free charge
after every N paid charges. This is completely separate from crews, pots and weekly targets."""
from datetime import timedelta

from . import activity
from .auth import normalise_phone
from .db import AppError, get_settings, one, scalar
from .pricing import price_at
from .timeutil import parse, ts


def clean_phone(phone):
    p = normalise_phone(phone)
    if len(p) != 11 or not p.startswith("0"):
        raise AppError("Enter an 11-digit phone number, like 0803 123 4567.")
    return p


def driver_with_phone(con, phone):
    return one(con, "SELECT id, name FROM drivers WHERE phone = ?", phone)


def get_or_create(con, now, phone, name=None):
    """Find a customer by phone, creating them on their first visit."""
    phone = clean_phone(phone)
    if driver_with_phone(con, phone):
        raise AppError("That number belongs to a crew driver. Scan their QR code instead.")
    row = one(con, "SELECT * FROM customers WHERE phone = ?", phone)
    if row:
        if name and not row["name"]:
            con.execute("UPDATE customers SET name = ? WHERE id = ?", (name.strip()[:60], row["id"]))
            row = one(con, "SELECT * FROM customers WHERE id = ?", row["id"])
        return row
    name = (name or "").strip()[:60] or None
    cur = con.execute("INSERT INTO customers (phone, name, created_at) VALUES (?,?,?)", (phone, name, ts(now)))
    activity.log(con, now, "customer.added", f"New customer {name or phone}", "customer", cur.lastrowid)
    return one(con, "SELECT * FROM customers WHERE id = ?", cur.lastrowid)


def label(c):
    return c["name"] or c["phone"]


def usable_reward(con, customer_id, at):
    return one(con, "SELECT * FROM customer_rewards WHERE customer_id = ? AND used_at IS NULL "
                    "AND (expires_at IS NULL OR expires_at > ?) ORDER BY earned_at LIMIT 1", customer_id, ts(at))


def add_stamp(con, customer, at, s):
    """One paid charge: add a stamp, and turn a full card into a free charge."""
    every = s["customer_reward_every"]
    stamps = scalar(con, "SELECT stamps FROM customers WHERE id = ?", customer["id"]) + 1
    if stamps >= every:
        stamps -= every
        days = s["customer_reward_expiry_days"]
        expires = ts(at + timedelta(days=days)) if days else None
        cur = con.execute("INSERT INTO customer_rewards (customer_id, earned_at, expires_at) VALUES (?,?,?)",
                          (customer["id"], ts(at), expires))
        activity.log(con, at, "reward.earned",
                     f"{label(customer)} earned a free charge" + (f" (use by {parse(expires).strftime('%d/%m/%Y')})" if expires else ""),
                     "customer", customer["id"], actor="System")
    con.execute("UPDATE customers SET stamps = ?, last_visit = ? WHERE id = ?", (stamps, ts(at), customer["id"]))


def use_reward(con, customer, at, session_id):
    r = usable_reward(con, customer["id"], at)
    con.execute("UPDATE customer_rewards SET used_at = ?, session_id = ? WHERE id = ?", (ts(at), session_id, r["id"]))
    con.execute("UPDATE customers SET last_visit = ? WHERE id = ?", (ts(at), customer["id"]))


def charging_session(con, customer_id):
    return one(con, "SELECT * FROM sessions WHERE customer_id = ? AND ended_at IS NULL", customer_id)


def customer_view(con, now, phone, name=None):
    """What the attendant sees after typing a customer's phone number on the Scan page."""
    s = get_settings(con)
    phone = clean_phone(phone)
    drv = driver_with_phone(con, phone)
    price = price_at(con, "customer", now)
    idle = [r["id"] for r in con.execute("SELECT id FROM chargers WHERE status = 'idle' ORDER BY id")]
    base = {"phone": phone, "price": price, "every": s["customer_reward_every"], "idle_bays": idle,
            "expiry_days": s["customer_reward_expiry_days"]}
    if drv:
        return {**base, "state": "driver", "driver": {"id": drv["id"], "name": drv["name"]}}
    c = one(con, "SELECT * FROM customers WHERE phone = ?", phone)
    if not c:
        return {**base, "state": "new", "customer": None, "stamps": 0}
    sess = charging_session(con, c["id"])
    reward = usable_reward(con, c["id"], now)
    visits = scalar(con, "SELECT COUNT(*) FROM sessions WHERE customer_id = ?", c["id"])
    out = {**base, "customer": {"id": c["id"], "name": c["name"], "phone": c["phone"], "visits": visits},
           "stamps": c["stamps"],
           "reward": {"id": reward["id"], "expires": parse(reward["expires_at"]).strftime("%d/%m/%Y") if reward["expires_at"] else None,
                      "count": scalar(con, "SELECT COUNT(*) FROM customer_rewards WHERE customer_id = ? AND used_at IS NULL "
                                           "AND (expires_at IS NULL OR expires_at > ?)", c["id"], ts(now))} if reward else None}
    if sess:
        out["state"] = "charging"
        out["charging"] = {"bay": sess["charger_id"], "minutes": int((now - parse(sess["started_at"])).total_seconds() // 60),
                           "label": "Free charge" if sess["mode"] == "reward" else "Paid", "mode": sess["mode"],
                           "start_pct": sess["start_pct"], "rate": 0 if sess["mode"] == "reward" else sess["rate"]}
    else:
        out["state"] = "reward" if reward else "paid"
    return out


def rename(con, now, customer_id, name):
    c = one(con, "SELECT * FROM customers WHERE id = ?", customer_id)
    if not c:
        raise AppError("Customer not found.", 404)
    name = (name or "").strip()[:60] or None
    con.execute("UPDATE customers SET name = ? WHERE id = ?", (name, customer_id))
    activity.log(con, now, "customer.renamed", f"Customer {c['phone']} renamed to {name or '(no name)'}", "customer", customer_id)
    return {"ok": True}


def customers_list(con, now):
    s = get_settings(con)
    rows = []
    for c in con.execute("SELECT * FROM customers ORDER BY last_visit DESC NULLS LAST, id DESC").fetchall():
        agg = one(con, "SELECT COUNT(*) AS visits, COALESCE(SUM(amount), 0) AS spent, "
                       "COALESCE(SUM(CASE WHEN mode = 'walkin' THEN 1 ELSE 0 END), 0) AS paid "
                       "FROM sessions WHERE customer_id = ?", c["id"])
        rw = one(con, "SELECT COUNT(*) AS earned, COALESCE(SUM(CASE WHEN used_at IS NOT NULL THEN 1 ELSE 0 END), 0) AS used, "
                      "COALESCE(SUM(CASE WHEN used_at IS NULL AND (expires_at IS NULL OR expires_at > ?) THEN 1 ELSE 0 END), 0) AS ready, "
                      "COALESCE(SUM(CASE WHEN used_at IS NULL AND expires_at <= ? THEN 1 ELSE 0 END), 0) AS expired "
                      "FROM customer_rewards WHERE customer_id = ?", ts(now), ts(now), c["id"])
        rows.append({"id": c["id"], "name": c["name"], "phone": c["phone"], "stamps": c["stamps"],
                     "visits": agg["visits"], "paid": agg["paid"], "spent": agg["spent"],
                     "rewards": {"earned": rw["earned"], "used": rw["used"], "ready": rw["ready"], "expired": rw["expired"]},
                     "last_visit": parse(c["last_visit"]).strftime("%d/%m/%Y") if c["last_visit"] else None,
                     "since": parse(c["created_at"]).strftime("%d/%m/%Y")})
    return {"customers": rows, "every": s["customer_reward_every"], "expiry_days": s["customer_reward_expiry_days"],
            "price": price_at(con, "customer", now)}
