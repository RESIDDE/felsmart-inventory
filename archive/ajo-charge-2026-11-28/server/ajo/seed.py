"""Database setup and the sample crews, drivers and charging history."""
import os
import random
from datetime import timedelta

from . import activity, customers
from .actions import repay_tab
from .auth import hash_secret
from .config import ADMIN_EMAIL, ADMIN_PASSWORD, DATA_DIR, DB_PATH, DEFAULT_RATES, DEFAULT_SETTINGS, DEMO_DRIVER_PIN
from .db import AUTH_SCHEMA, DATA_SCHEMA, DATA_TABLES, SCHEMA_VERSION, connect, get_settings, one, scalar
from .rules import record_charge, sweep, tab_status, usable_free_day
from .timeutil import day_start, now_local, parse, ts, week_start

CREWS = {
    "Wuse Kings": [("Abdullahi Bello", "Wuse"), ("Kelechi Okoro", "Wuse"), ("Musa Umar", "Wuse 2"),
                   ("Chinedu Okafor", "Wuse"), ("Ibrahim Bala", "Garki"), ("Tunde Adeyemi", "Wuse 2")],
    "Gwarinpa Movers": [("Halima Sani", "Gwarinpa"), ("Yusuf Danjuma", "Gwarinpa"), ("Blessing Okon", "Life Camp"),
                        ("Femi Ajayi", "Gwarinpa"), ("Aisha Garba", "Kado"), ("Victor Nwosu", "Gwarinpa")],
    "Jabi Lake Crew": [("Grace Akpan", "Jabi"), ("Uche Nnamdi", "Utako"), ("Bashir Lawal", "Jabi"),
                       ("Ngozi Eke", "Jabi"), ("Segun Bakare", "Utako"), ("Hauwa Idris", "Jabi")],
    "Kubwa Riders": [("Emeka Nwankwo", "Kubwa"), ("Sadiq Abubakar", "Kubwa"), ("Joy Effiong", "Dutse"),
                     ("Ifeanyi Obi", "Kubwa"), ("Kabiru Yakubu", "Bwari"), ("Ruth Adamu", "Kubwa")],
    "Lugbe Express": [("Sani Musa", "Lugbe"), ("Esther John", "Lugbe"), ("Ahmed Ali", "Airport Road")],
}
WAITING = [("Daniel Agu", "Lugbe", 4), ("Fatima Oladipo", "Lugbe", 3), ("Peter Edet", "Airport Road", 2),
           ("Zainab Kabir", "Kubwa", 1)]
# Sample regular customers. The first six are frequent visitors, so some have earned free charges.
CUSTOMERS = ["Amaka Obi", "Tolu Adebayo", "Chidi Eze", "Hadiza Bello", "Kunle Bakare", "Ngozi Umeh",
             "Funke Ola", "Ibrahim Yusuf", "Bisi Adeyemi", "Emeka Okeke", "Seun Ajayi", "Uju Nnaji",
             "Nkechi Ibe", "Abubakar Sule", "Tope Ogun", "Ifeoma Chukwu", "Sola Adewale", "Maryam Lawal",
             "Gbenga Afolabi", "Chioma Nwosu", "Danladi Garba", "Ronke Balogun", "Musa Danladi", "Efe Okoro"]
CUSTOMER_WEIGHTS = [6] * 6 + [2] * 8 + [1] * 10


def seed_customers(con, crnd, created):
    ids, used = [], set()
    for name in CUSTOMERS:
        while True:
            phone = crnd.choice(["0805", "0812", "0909", "0706", "0816"]) + str(crnd.randint(1000000, 9999999))
            if phone not in used:
                break
        used.add(phone)
        ids.append(con.execute("INSERT INTO customers (phone, name, created_at) VALUES (?,?,?)",
                               (phone, name, ts(created))).lastrowid)
    return ids


def seed(con, now):
    token = activity.set_actor("Station admin")
    try:
        _seed(con, now)
    finally:
        activity.reset_actor(token)


def _seed(con, now):
    rnd = random.Random(2026)
    crnd = random.Random(77)   # customers use their own random numbers, so the drivers' sample data is unchanged
    prnd = random.Random(9)    # so do battery levels

    def battery():
        start = prnd.randint(8, 45)
        return {"start_pct": start, "end_pct": min(100, start + prnd.randint(30, 70))}
    con.executescript(DATA_SCHEMA)
    launch_start = week_start(now) - timedelta(days=14)          # today falls in week 3 of the season
    settings = dict(DEFAULT_SETTINGS)
    settings["launch_start"] = ts(launch_start)
    settings["launch_end"] = ts(launch_start + timedelta(weeks=DEFAULT_SETTINGS["season_weeks"]))
    settings["demo"] = "1"
    con.executemany("INSERT INTO settings VALUES (?,?)", [(k, str(v)) for k, v in settings.items()])
    con.executemany("INSERT INTO chargers (id, status, since) VALUES (?, 'idle', ?)",
                    [(i, ts(now - timedelta(minutes=rnd.randint(3, 50)))) for i in range(1, 11)])
    for audience in ("driver", "customer"):
        con.execute("INSERT INTO prices (audience, amount, effective_from, created_at, note) VALUES (?,?,?,?,?)",
                    (audience, DEFAULT_RATES[audience], ts(launch_start), ts(launch_start), "starting price"))
    s = get_settings(con)
    customer_ids = seed_customers(con, crnd, launch_start)
    pin_hash = hash_secret(DEMO_DRIVER_PIN)  # one hash shared by every sample driver keeps seeding fast

    phone_n, plate_n = 8030000000, 100
    for crew_name, people in CREWS.items():
        created = launch_start if crew_name != "Lugbe Express" else day_start(now) - timedelta(days=4)
        crew_id = con.execute("INSERT INTO crews (name, created_at) VALUES (?,?)", (crew_name, ts(created))).lastrowid
        for pos, (name, area) in enumerate(people, 1):
            phone_n += rnd.randint(1000, 90000)
            plate_n += rnd.randint(3, 40)
            con.execute("INSERT INTO drivers (name, phone, plate, area, pin_hash, crew_id, rotation_pos, joined_at, "
                        "created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                        (name, "0" + str(phone_n), f"ABJ-{plate_n}{rnd.choice('ABCDEFGHJK')}{rnd.choice('ABCDEFGHJK')}",
                         area, pin_hash, crew_id, pos, ts(created), ts(created)))
    for name, area, days in WAITING:
        phone_n += rnd.randint(1000, 90000)
        plate_n += rnd.randint(3, 40)
        when = now - timedelta(days=days, hours=rnd.randint(1, 8))
        con.execute("INSERT INTO drivers (name, phone, plate, area, pin_hash, waiting_since, created_at) "
                    "VALUES (?,?,?,?,?,?,?)", (name, "0" + str(phone_n), f"ABJ-{plate_n}KC", area, pin_hash,
                                               ts(when), ts(when)))

    drivers = con.execute("SELECT * FROM drivers WHERE crew_id IS NOT NULL").fetchall()
    by_name = {d["name"]: d for d in drivers}
    yesterday = day_start(now) - timedelta(days=1)

    day = launch_start
    while day <= day_start(now):
        sweep(con, day, s)
        is_today = day == day_start(now)
        for d in drivers:
            d = one(con, "SELECT * FROM drivers WHERE id = ?", d["id"])
            if parse(d["joined_at"]) > day:
                continue
            if d["name"] == "Ibrahim Bala":
                n = rnd.choice([1, 1, 1, 2])
            else:
                n = rnd.choices([1, 2, 3, 3, 4], weights=[1, 4, 6, 4, 1])[0]
            times = sorted(day + timedelta(minutes=rnd.randint(330, 1320)) for _ in range(n))
            took_tab = False
            for i, at in enumerate(times):
                if is_today and at > now - timedelta(minutes=50):
                    continue
                mode = "paid"
                if usable_free_day(con, d["id"], at, s):
                    mode = "free"
                elif i == 0 and (rnd.random() < 0.35 or (d["name"] == "Emeka Nwankwo" and day == yesterday)):
                    cur = one(con, "SELECT * FROM drivers WHERE id = ?", d["id"])
                    if tab_status(con, cur, at, s)["allowed"]:
                        mode = "tab"
                        took_tab = True
                record_charge(con, d, mode, at, rnd.choice([1, 2, 3, 4, 5, 6, 7, 8, 10]), s,
                              ended_at=at + timedelta(minutes=rnd.randint(32, 58)), **battery())
            if took_tab and not (d["name"] == "Emeka Nwankwo" and day == yesterday):
                tab = one(con, "SELECT * FROM tabs WHERE driver_id = ? AND status = 'open'", d["id"])
                pay_at = day + timedelta(hours=rnd.randint(19, 23), minutes=rnd.randint(0, 58))
                if tab and (not is_today or pay_at < now):
                    repay_tab(con, pay_at, tab["id"])
        # a few regular customers each day; most give their phone number and collect stamps
        walkins = []
        for _ in range(rnd.randint(3, 7)):
            at = day + timedelta(minutes=rnd.randint(420, 1260))
            if not is_today or at < now - timedelta(minutes=50):
                walkins.append((at, rnd.randint(1, 10)))
        for at, bay in sorted(walkins):
            cust = None
            if crnd.random() < 0.7:
                cust = one(con, "SELECT * FROM customers WHERE id = ?", crnd.choices(customer_ids, weights=CUSTOMER_WEIGHTS)[0])
            mode = "reward" if cust and customers.usable_reward(con, cust["id"], at) and crnd.random() < 0.7 else "walkin"
            record_charge(con, None, mode, at, bay, s, ended_at=at + timedelta(minutes=45), customer=cust, **battery())
        day += timedelta(days=1)

    # what is happening on the forecourt right now
    live = [(1, "Abdullahi Bello", "paid", 24), (2, "Kelechi Okoro", "paid", 11), (5, "Tunde Adeyemi", "paid", 37),
            (7, None, "walkin", 18)]
    for bay, name, mode, mins in live:
        at = now - timedelta(minutes=mins)
        driver = by_name.get(name)
        record_charge(con, driver, mode, at, bay, s, start_pct=prnd.randint(10, 40))
        con.execute("UPDATE chargers SET status = 'charging', since = ? WHERE id = ?", (ts(at), bay))
    for d in drivers:
        if usable_free_day(con, d["id"], now, s) and not one(con, "SELECT 1 FROM sessions WHERE driver_id = ? AND ended_at IS NULL", d["id"]):
            free_bay = scalar(con, "SELECT id FROM chargers WHERE status = 'idle' AND id NOT IN (9) ORDER BY id LIMIT 1")
            if free_bay:
                at = now - timedelta(minutes=rnd.randint(5, 30))
                record_charge(con, d, "free", at, free_bay, s, start_pct=prnd.randint(10, 40))
                con.execute("UPDATE chargers SET status = 'charging', since = ? WHERE id = ?", (ts(at), free_bay))
            break
    con.execute("UPDATE chargers SET status = 'offline', note = 'Stopped mid-charge, fault logged', since = ? WHERE id = 9",
                (ts(now - timedelta(minutes=95)),))
    sweep(con, now, s)


def ensure_staff(con, now):
    if not scalar(con, "SELECT COUNT(*) FROM staff"):
        con.execute("INSERT INTO staff (name, email, password_hash, created_at) VALUES (?,?,?,?)",
                    ("Station admin", ADMIN_EMAIL, hash_secret(ADMIN_PASSWORD), ts(now)))


def init_db(reset=False):
    """Create the database on first run (with sample data), or wipe and rebuild it with reset=True."""
    os.makedirs(os.path.dirname(DB_PATH) or DATA_DIR, exist_ok=True)
    if reset and os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    fresh = not os.path.exists(DB_PATH)
    con = connect()
    try:
        con.executescript(AUTH_SCHEMA)
        now = now_local()
        ensure_staff(con, now)
        has_data = one(con, "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'")
        version = scalar(con, "SELECT value FROM app_settings WHERE key = 'schema_version'")
        if not has_data:
            seed(con, now)
        elif version != SCHEMA_VERSION:
            print("This version stores more data, so the sample data has been rebuilt.", flush=True)
            reset_demo(con, now)
        con.execute("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('schema_version', ?)", (SCHEMA_VERSION,))
        con.commit()
    except Exception:
        con.close()
        if fresh and os.path.exists(DB_PATH):
            os.remove(DB_PATH)
        raise
    con.close()
    return fresh


def reset_demo(con, now):
    """Reload the sample data. Staff accounts and staff sign-ins are kept."""
    con.commit()
    con.execute("PRAGMA foreign_keys = OFF")
    con.executescript("".join(f"DROP TABLE IF EXISTS {t};" for t in DATA_TABLES))
    con.execute("DELETE FROM auth_sessions WHERE kind = 'driver'")
    seed(con, now)
    activity.log(con, now, "demo.reset", "Reloaded the sample data")
    con.commit()
    con.execute("PRAGMA foreign_keys = ON")
