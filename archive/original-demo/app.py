#!/usr/bin/env python3
"""
Ajo Charge: crew esusu charging and Crew Tab credit for the Felsmart EV charging station.

Runs with plain Python 3.9+ (no packages to install).

    python3 app.py            start on http://localhost:8000
    python3 app.py --reset    wipe the database and load fresh demo data
    python3 app.py --port 9000

Open http://localhost:8000 and pick the driver app or the admin dashboard.
"""
import argparse
import functools
import json
import os
import random
import re
import sqlite3
import sys
import threading
from datetime import datetime, timedelta
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

BASE = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE, "ajo_charge.db")
STATIC = os.path.join(BASE, "static")
LOCK = threading.Lock()
FMT = "%Y-%m-%d %H:%M:%S"


# ---------------------------------------------------------------- time helpers

def ts(dt):
    return dt.strftime(FMT)


def parse(s):
    return datetime.strptime(s, FMT)


def now_local():
    return datetime.now().replace(microsecond=0)


def day_start(dt):
    return datetime.combine(dt.date(), datetime.min.time())


def week_start(dt):
    return day_start(dt) - timedelta(days=dt.weekday())


def end_of_day(dt):
    return day_start(dt) + timedelta(hours=23, minutes=59, seconds=59)


class AppError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


# ---------------------------------------------------------------- database

SCHEMA = """
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE crews (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  pot_progress INTEGER NOT NULL DEFAULT 0,   -- paid charges counted toward the next free charge
  pot_free INTEGER NOT NULL DEFAULT 0,       -- free charges saved in the pot (can go below 0 after a deduction)
  created_at TEXT NOT NULL
);

CREATE TABLE drivers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  plate TEXT NOT NULL UNIQUE,
  area TEXT,
  crew_id INTEGER REFERENCES crews(id),
  rotation_pos INTEGER,
  joined_at TEXT,
  waiting_since TEXT,
  last_free_at TEXT,
  tab_clean_days INTEGER NOT NULL DEFAULT 0,
  tab_defaults INTEGER NOT NULL DEFAULT 0,
  tab_suspended_until TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE chargers (
  id INTEGER PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'charging', 'offline')),
  note TEXT,
  since TEXT
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  charger_id INTEGER NOT NULL REFERENCES chargers(id),
  driver_id INTEGER REFERENCES drivers(id),
  crew_id INTEGER REFERENCES crews(id),
  mode TEXT NOT NULL CHECK (mode IN ('paid', 'free', 'tab', 'walkin')),
  amount INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX ix_sessions_driver ON sessions(driver_id, started_at);
CREATE INDEX ix_sessions_started ON sessions(started_at);

CREATE TABLE free_days (
  id INTEGER PRIMARY KEY,
  crew_id INTEGER NOT NULL REFERENCES crews(id),
  driver_id INTEGER NOT NULL REFERENCES drivers(id),
  source TEXT NOT NULL,                       -- 'pot' or 'bonus'
  granted_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_date TEXT,                             -- the one calendar day it is used on
  charges_used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE tabs (
  id INTEGER PRIMARY KEY,
  driver_id INTEGER NOT NULL REFERENCES drivers(id),
  crew_id INTEGER NOT NULL REFERENCES crews(id),
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  amount INTEGER NOT NULL,
  taken_at TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'repaid', 'overdue', 'deducted', 'paid_late')),
  settled_at TEXT
);

CREATE TABLE week_checks (
  crew_id INTEGER NOT NULL,
  week_start TEXT NOT NULL,
  awarded INTEGER NOT NULL,
  PRIMARY KEY (crew_id, week_start)
);
"""

DEFAULT_SETTINGS = {
    "price_per_charge": 8500,     # naira, sample until Felsmart confirms
    "launch_rate": 6,             # Launch Season: 1 free charge per 6 paid
    "standard_rate": 8,           # after Launch Season: 1 free per 8 paid
    "free_day_charges": 3,        # free charges in one Free Charge Day
    "weekly_target": 15,          # paid charges in the last 7 days to keep your turn
    "crew_size": 6,
    "tab_min_members": 4,         # Crew Tab opens when a crew has this many members
    "tab_limit": 1,               # tab charges per day for new drivers
    "tab_trusted_limit": 2,       # tab charges per day after enough clean days
    "trusted_after_days": 30,
    "suspension_days": 30,        # Crew Tab pause after a missed repayment
    "max_defaults": 2,            # second miss closes Crew Tab for good
    "free_day_valid_days": 7,
    "season_weeks": 13,
}
INT_SETTINGS = set(DEFAULT_SETTINGS)


def connect():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def get_settings(con):
    s = {}
    for row in con.execute("SELECT key, value FROM settings"):
        s[row["key"]] = int(row["value"]) if row["key"] in INT_SETTINGS else row["value"]
    return s


def current_rate(s, now):
    return s["launch_rate"] if now < parse(s["launch_end"]) else s["standard_rate"]


def one(con, sql, *args):
    return con.execute(sql, args).fetchone()


def scalar(con, sql, *args):
    row = con.execute(sql, args).fetchone()
    return row[0] if row else None


# ---------------------------------------------------------------- core rules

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


def try_grant(con, crew_id, now, s):
    """Hand out Free Days while the pot holds enough free charges and someone is eligible."""
    granted = []
    while True:
        crew = one(con, "SELECT * FROM crews WHERE id = ?", crew_id)
        if crew["pot_free"] < s["free_day_charges"]:
            break
        winner = None
        for d in rotation(con, crew_id):
            if usable_free_day(con, d["id"], now, s):
                continue
            if rolling_paid(con, d["id"], now) >= s["weekly_target"]:
                winner = d
                break
        if winner is None:
            break  # nobody eligible yet: the free charges stay in the pot
        con.execute("INSERT INTO free_days (crew_id, driver_id, source, granted_at, expires_at) VALUES (?,?,?,?,?)",
                    (crew_id, winner["id"], "pot", ts(now), ts(now + timedelta(days=s["free_day_valid_days"]))))
        con.execute("UPDATE crews SET pot_free = pot_free - ? WHERE id = ?", (s["free_day_charges"], crew_id))
        con.execute("UPDATE drivers SET last_free_at = ? WHERE id = ?", (ts(now), winner["id"]))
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


def record_charge(con, driver, mode, at, charger_id, s, ended_at=None):
    """Write one charge and apply every rule that follows from it."""
    crew_id = driver["crew_id"] if driver else None
    amount = s["price_per_charge"]
    if mode == "free":
        fd = usable_free_day(con, driver["id"], at, s)
        if not fd:
            raise AppError(f"{driver['name']} has no Free Charge Day available right now.")
        con.execute("UPDATE free_days SET charges_used = charges_used + 1, used_date = ? WHERE id = ?",
                    (at.date().isoformat(), fd["id"]))
        amount = 0
    elif mode == "tab":
        info = tab_status(con, driver, at, s)
        if not info["allowed"]:
            raise AppError(info["reason"])
    cur = con.execute(
        "INSERT INTO sessions (charger_id, driver_id, crew_id, mode, amount, started_at, ended_at) VALUES (?,?,?,?,?,?,?)",
        (charger_id, driver["id"] if driver else None, crew_id, mode, amount, ts(at), ts(ended_at) if ended_at else None))
    session_id = cur.lastrowid
    if mode == "tab":
        con.execute("INSERT INTO tabs (driver_id, crew_id, session_id, amount, taken_at, due_at, status) "
                    "VALUES (?,?,?,?,?,?, 'open')",
                    (driver["id"], crew_id, session_id, amount, ts(at), ts(end_of_day(at))))
    if mode in ("paid", "tab") and crew_id:
        add_to_pot(con, crew_id, at, s)
    return session_id


def sweep(con, now, s=None):
    """Midnight jobs: mark unpaid tabs overdue and award the Full Crew Bonus for last week."""
    s = s or get_settings(con)
    for tab in con.execute("SELECT * FROM tabs WHERE status = 'open' AND due_at < ?", (ts(now),)).fetchall():
        con.execute("UPDATE tabs SET status = 'overdue' WHERE id = ?", (tab["id"],))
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
            try_grant(con, crew["id"], now, s)


# ---------------------------------------------------------------- actions

def get_driver(con, driver_id):
    d = one(con, "SELECT * FROM drivers WHERE id = ?", driver_id)
    if not d:
        raise AppError("Driver not found.", 404)
    return d


def start_charge(con, now, charger_id, driver_id, mode):
    s = get_settings(con)
    charger = one(con, "SELECT * FROM chargers WHERE id = ?", charger_id)
    if not charger:
        raise AppError("Charger not found.", 404)
    if charger["status"] != "idle":
        raise AppError(f"Bay {charger_id} is {charger['status']}, pick a free bay.")
    driver = None
    if mode == "walkin":
        driver_id = None
    else:
        if mode not in ("paid", "free", "tab"):
            raise AppError("Unknown payment type.")
        driver = get_driver(con, driver_id)
        if one(con, "SELECT 1 FROM sessions WHERE driver_id = ? AND ended_at IS NULL", driver_id):
            raise AppError(f"{driver['name']} is already charging.")
    session_id = record_charge(con, driver, mode, now, charger_id, s)
    con.execute("UPDATE chargers SET status = 'charging', since = ?, note = NULL WHERE id = ?", (ts(now), charger_id))
    return {"session_id": session_id}


def end_charge(con, now, charger_id):
    sess = one(con, "SELECT * FROM sessions WHERE charger_id = ? AND ended_at IS NULL", charger_id)
    if not sess:
        raise AppError(f"Nothing is charging on bay {charger_id}.")
    con.execute("UPDATE sessions SET ended_at = ? WHERE id = ?", (ts(now), sess["id"]))
    con.execute("UPDATE chargers SET status = 'idle', since = ? WHERE id = ?", (ts(now), charger_id))
    return {"ok": True}


def set_charger(con, now, charger_id, status, note=None):
    charger = one(con, "SELECT * FROM chargers WHERE id = ?", charger_id)
    if not charger:
        raise AppError("Charger not found.", 404)
    if charger["status"] == "charging":
        raise AppError("End the charge on this bay first.")
    if status not in ("idle", "offline"):
        raise AppError("Unknown charger status.")
    con.execute("UPDATE chargers SET status = ?, since = ?, note = ? WHERE id = ?", (status, ts(now), note, charger_id))
    return {"ok": True}


def repay_tab(con, now, tab_id, driver_id=None):
    tab = one(con, "SELECT * FROM tabs WHERE id = ?", tab_id)
    if not tab or (driver_id and tab["driver_id"] != driver_id):
        raise AppError("Tab not found.", 404)
    if tab["status"] == "open":
        con.execute("UPDATE tabs SET status = 'repaid', settled_at = ? WHERE id = ?", (ts(now), tab_id))
        con.execute("UPDATE drivers SET tab_clean_days = tab_clean_days + 1 WHERE id = ?", (tab["driver_id"],))
    elif tab["status"] == "overdue":
        con.execute("UPDATE tabs SET status = 'paid_late', settled_at = ? WHERE id = ?", (ts(now), tab_id))
    else:
        raise AppError("This tab is already settled.")
    return {"ok": True}


def deduct_tab(con, now, tab_id):
    tab = one(con, "SELECT * FROM tabs WHERE id = ?", tab_id)
    if not tab:
        raise AppError("Tab not found.", 404)
    if tab["status"] != "overdue":
        raise AppError("Only an overdue tab can be taken from the crew pot.")
    con.execute("UPDATE tabs SET status = 'deducted', settled_at = ? WHERE id = ?", (ts(now), tab_id))
    con.execute("UPDATE crews SET pot_free = pot_free - 1 WHERE id = ?", (tab["crew_id"],))
    return {"ok": True}


def clean(value, label, pattern=None, required=True):
    value = (value or "").strip()
    if required and not value:
        raise AppError(f"{label} is required.")
    if len(value) > 80:
        raise AppError(f"{label} is too long.")
    if pattern and value and not re.fullmatch(pattern, value):
        raise AppError(f"{label} doesn't look right.")
    return value


def register_driver(con, now, body):
    name = clean(body.get("name"), "Name")
    phone = clean(body.get("phone"), "Phone", r"[0-9+ ]{7,16}")
    plate = clean(body.get("plate"), "Plate number").upper()
    area = clean(body.get("area"), "Area", required=False)
    if one(con, "SELECT 1 FROM drivers WHERE phone = ? OR plate = ?", phone, plate):
        raise AppError("A driver with that phone or plate is already registered.")
    cur = con.execute("INSERT INTO drivers (name, phone, plate, area, waiting_since, created_at) VALUES (?,?,?,?,?,?)",
                      (name, phone, plate, area, ts(now), ts(now)))
    return {"id": cur.lastrowid}


def create_crew(con, now, body):
    name = clean(body.get("name"), "Crew name")
    if one(con, "SELECT 1 FROM crews WHERE name = ?", name):
        raise AppError("That crew name is taken.")
    cur = con.execute("INSERT INTO crews (name, created_at) VALUES (?,?)", (name, ts(now)))
    return {"id": cur.lastrowid}


def place_driver(con, now, driver_id, crew_id):
    s = get_settings(con)
    driver = get_driver(con, driver_id)
    if driver["crew_id"]:
        raise AppError(f"{driver['name']} is already in a crew.")
    crew = one(con, "SELECT * FROM crews WHERE id = ?", crew_id)
    if not crew:
        raise AppError("Crew not found.", 404)
    count = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id = ?", crew_id)
    if count >= s["crew_size"]:
        raise AppError(f"{crew['name']} is full.")
    pos = (scalar(con, "SELECT MAX(rotation_pos) FROM drivers WHERE crew_id = ?", crew_id) or 0) + 1
    con.execute("UPDATE drivers SET crew_id = ?, rotation_pos = ?, joined_at = ?, waiting_since = NULL WHERE id = ?",
                (crew_id, pos, ts(now), driver_id))
    return {"ok": True}


# ---------------------------------------------------------------- read models

def initials(name):
    parts = [p for p in name.split() if p]
    return "".join(p[0] for p in parts[:2]).upper()


def short(name):
    parts = name.split()
    return parts[0] + (" " + parts[1][0] + "." if len(parts) > 1 else "")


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


def driver_view(con, now, driver_id):
    s = get_settings(con)
    d = get_driver(con, driver_id)
    out = {"driver": {"id": d["id"], "name": d["name"], "first": d["name"].split()[0], "initials": initials(d["name"]),
                      "plate": d["plate"], "phone": d["phone"]},
           "season": season(s, now),
           "settings": {k: s[k] for k in ("price_per_charge", "free_day_charges", "weekly_target", "crew_size",
                                         "tab_min_members", "trusted_after_days", "suspension_days")},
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
        out["waiting_since"] = d["waiting_since"]
    open_tab = one(con, "SELECT * FROM tabs WHERE driver_id = ? AND status IN ('open','overdue') ORDER BY taken_at LIMIT 1",
                   d["id"])
    hist = con.execute("SELECT * FROM tabs WHERE driver_id = ? ORDER BY taken_at DESC LIMIT 8", (d["id"],)).fetchall()
    out["tab"] = tab_status(con, d, now, s)
    out["tab"]["open"] = None if not open_tab else {
        "id": open_tab["id"], "amount": open_tab["amount"], "status": open_tab["status"],
        "taken": parse(open_tab["taken_at"]).strftime("%a %d %b, %I:%M %p"),
        "due": open_tab["due_at"], "seconds_left": max(0, int((parse(open_tab["due_at"]) - now).total_seconds()))}
    out["tab"]["history"] = [{"day": parse(t["taken_at"]).strftime("%a %d %b"), "amount": t["amount"],
                              "status": t["status"],
                              "settled": parse(t["settled_at"]).strftime("%I:%M %p") if t["settled_at"] else None}
                             for t in hist]
    return out


def admin_view(con, now):
    s = get_settings(con)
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
    online = scalar(con, "SELECT COUNT(*) FROM chargers WHERE status != 'offline'") or 1
    used = 0
    for r in con.execute("SELECT started_at, ended_at FROM sessions WHERE (ended_at IS NULL OR ended_at > ?) "
                         "AND started_at < ?", (ts(today), later)):
        a = max(parse(r["started_at"]), today)
        b = parse(r["ended_at"]) if r["ended_at"] else now
        used += max(0, (min(b, now) - a).total_seconds() / 60)
    busy = round(100 * used / (online * elapsed))

    tabs_today = con.execute("SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS amt FROM tabs WHERE taken_at >= ?",
                             (ts(today),)).fetchone()
    settled = con.execute("SELECT status, COUNT(*) AS n FROM tabs WHERE taken_at >= ? AND status != 'open' "
                          "GROUP BY status", (ts(today - timedelta(days=30)),)).fetchall()
    settled = {r["status"]: r["n"] for r in settled}
    total_settled = sum(settled.values())
    on_time = round(100 * settled.get("repaid", 0) / total_settled) if total_settled else 100

    crews_rows = con.execute("SELECT * FROM crews ORDER BY id").fetchall()
    drivers_in_crews = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id IS NOT NULL")
    forming = [c for c in crews_rows if scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id = ?", c["id"]) < s["crew_size"]]

    change = None if not last_week_same else round(100 * (charges_today - last_week_same) / last_week_same)
    kpis = [
        {"label": "Charges today", "value": str(charges_today),
         "sub": f"Same time last week: {last_week_same}" if change is None else f"{'Up' if change >= 0 else 'Down'} {abs(change)}% on last {now.strftime('%A')} by this time"},
        {"label": "Chargers busy today", "value": f"{busy}%", "sub": f"{online} of 10 bays online"},
        {"label": "Crews", "value": str(len(crews_rows)), "sub": f"{drivers_in_crews} drivers · {len(forming)} not full"},
        {"label": "Free charges this week", "value": str(free_week),
         "sub": f"{round(100 * free_week / crew_charges) if crew_charges else 0}% of crew charges"},
        {"label": "Crew Tabs today", "value": str(tabs_today["n"]), "sub": "₦{:,} on credit".format(tabs_today["amt"])},
        {"label": "Tabs repaid on time", "value": f"{on_time}%", "sub": "Last 30 days"},
    ]

    bays = []
    for c in con.execute("SELECT * FROM chargers ORDER BY id"):
        b = {"id": c["id"], "status": c["status"], "note": c["note"],
             "minutes": int((now - parse(c["since"])).total_seconds() // 60) if c["since"] else None}
        if c["status"] == "charging":
            sess = one(con, "SELECT s.*, d.name FROM sessions s LEFT JOIN drivers d ON d.id = s.driver_id "
                            "WHERE s.charger_id = ? AND s.ended_at IS NULL", c["id"])
            if sess:
                b["driver"] = short(sess["name"]) if sess["name"] else "Walk-in"
                b["mode"] = sess["mode"]
                b["minutes"] = int((now - parse(sess["started_at"])).total_seconds() // 60)
        bays.append(b)

    alerts = []
    for t in con.execute("SELECT t.*, d.name, c.name AS crew FROM tabs t JOIN drivers d ON d.id = t.driver_id "
                         "JOIN crews c ON c.id = t.crew_id WHERE t.status = 'overdue' ORDER BY t.taken_at"):
        alerts.append({"kind": "Overdue", "level": "bad", "title": f"{short(t['name'])} · {t['crew']}",
                       "detail": "₦{:,} tab not repaid by 11:59 pm on {}. Crew Tab is paused for {} days.".format(
                           t["amount"], parse(t["due_at"]).strftime("%a %d %b"), s["suspension_days"]),
                       "actions": [{"label": "Deduct from crew pot", "post": f"/api/admin/tabs/{t['id']}/deduct", "primary": True},
                                   {"label": "Mark paid late", "post": f"/api/admin/tabs/{t['id']}/repay"}]})
    for c in crews_rows:
        for m in members(con, c["id"]):
            n, status = member_status(con, m, now, s)
            if status == "At risk":
                alerts.append({"kind": "At risk", "level": "warn", "title": f"{short(m['name'])} · {c['name']}",
                               "detail": f"{n} of {s['weekly_target']} paid charges in the last 7 days. "
                                         f"Below target, they get skipped for their Free Day. Phone: {m['phone']}",
                               "actions": []})
    for c in con.execute("SELECT * FROM chargers WHERE status = 'offline'"):
        alerts.append({"kind": "Charger", "level": "info", "title": f"Bay {c['id']} offline",
                       "detail": (c["note"] or "No note") + (f" · since {parse(c['since']).strftime('%I:%M %p')}" if c["since"] else ""),
                       "actions": [{"label": "Bring back online", "post": f"/api/admin/chargers/{c['id']}/status",
                                    "body": {"status": "idle"}, "primary": True}]})
    waiting_n = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id IS NULL")
    for c in forming:
        n = scalar(con, "SELECT COUNT(*) FROM drivers WHERE crew_id = ?", c["id"])
        alerts.append({"kind": "Crew", "level": "good", "title": f"{c['name']} has {n} of {s['crew_size']}",
                       "detail": f"{s['crew_size'] - n} open spots. {waiting_n} drivers on the waiting list.", "actions": []})

    crews = []
    for c in crews_rows:
        ms = members(con, c["id"])
        order = rotation(con, c["id"])
        next_up = None
        for m in order:
            if usable_free_day(con, m["id"], now, s):
                continue
            if rolling_paid(con, m["id"], now) >= s["weekly_target"]:
                next_up = short(m["name"])
                break
        open_tabs = scalar(con, "SELECT COUNT(*) FROM tabs WHERE crew_id = ? AND status = 'open'", c["id"])
        overdue = scalar(con, "SELECT COUNT(*) FROM tabs WHERE crew_id = ? AND status = 'overdue'", c["id"])
        ready = [short(m["name"]) for m in ms if usable_free_day(con, m["id"], now, s)]
        if overdue:
            status, level = "Tab overdue", "warn"
        elif len(ms) < s["crew_size"]:
            status, level = "Forming", "neutral"
        else:
            status, level = "On track", "good"
        crews.append({
            "id": c["id"], "name": c["name"], "members": len(ms), "size": s["crew_size"],
            "paid_week": scalar(con, "SELECT COUNT(*) FROM sessions WHERE crew_id = ? AND mode IN ('paid','tab') "
                                     "AND started_at >= ?", c["id"], ts(wk)),
            "pot_free": c["pot_free"], "pot_progress": c["pot_progress"], "rate": current_rate(s, now),
            "free_days_total": scalar(con, "SELECT COUNT(*) FROM free_days WHERE crew_id = ?", c["id"]),
            "ready": ready, "next_up": next_up,
            "tab": ("Needs {} members".format(s["tab_min_members"]) if len(ms) < s["tab_min_members"]
                    else f"{open_tabs} open" + (f" · {overdue} overdue" if overdue else "")),
            "status": status, "level": level,
            "members_list": [{"id": m["id"], "name": m["name"]} for m in ms],
        })

    tabs = []
    for t in con.execute("SELECT t.*, d.name, d.tab_clean_days, c.name AS crew FROM tabs t "
                         "JOIN drivers d ON d.id = t.driver_id JOIN crews c ON c.id = t.crew_id "
                         "WHERE t.taken_at >= ? OR t.status = 'overdue' ORDER BY t.taken_at DESC", (ts(today),)):
        tabs.append({"id": t["id"], "driver": short(t["name"]), "crew": t["crew"], "amount": t["amount"],
                     "taken": parse(t["taken_at"]).strftime("%a %I:%M %p"), "clean_days": t["tab_clean_days"],
                     "status": t["status"]})
    ledger = con.execute("SELECT COALESCE(SUM(amount),0) AS out_, "
                         "COALESCE(SUM(CASE WHEN status IN ('repaid','paid_late') THEN amount END),0) AS back "
                         "FROM tabs WHERE taken_at >= ?", (ts(today),)).fetchone()
    overdue_amt = scalar(con, "SELECT COALESCE(SUM(amount),0) FROM tabs WHERE status = 'overdue'")

    waiting = [{"id": w["id"], "name": w["name"], "initials": initials(w["name"]), "area": w["area"] or "",
                "days": (now - parse(w["waiting_since"])).days if w["waiting_since"] else 0, "phone": w["phone"]}
               for w in con.execute("SELECT * FROM drivers WHERE crew_id IS NULL ORDER BY waiting_since")]

    roster = [{"id": d["id"], "name": d["name"], "crew": d["crew"] or "Waiting list"}
              for d in con.execute("SELECT d.id, d.name, c.name AS crew FROM drivers d LEFT JOIN crews c "
                                   "ON c.id = d.crew_id ORDER BY c.name IS NULL, c.name, d.name")]

    return {"now": now.strftime("%A, %d %B %Y · %I:%M %p"), "season": season(s, now), "kpis": kpis, "bays": bays,
            "alerts": alerts, "crews": crews, "tabs": tabs,
            "ledger": {"out": ledger["out_"], "back": ledger["back"], "overdue": overdue_amt},
            "waiting": waiting, "roster": roster,
            "open_crews": [{"id": c["id"], "name": c["name"]} for c in forming],
            "settings": s}


# ---------------------------------------------------------------- demo data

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


def seed(con, now):
    rnd = random.Random(2026)
    con.executescript(SCHEMA)
    launch_start = week_start(now) - timedelta(days=14)          # today falls in week 3 of the season
    settings = dict(DEFAULT_SETTINGS)
    settings["launch_start"] = ts(launch_start)
    settings["launch_end"] = ts(launch_start + timedelta(weeks=DEFAULT_SETTINGS["season_weeks"]))
    con.executemany("INSERT INTO settings VALUES (?,?)", [(k, str(v)) for k, v in settings.items()])
    con.executemany("INSERT INTO chargers (id, status, since) VALUES (?, 'idle', ?)",
                    [(i, ts(now - timedelta(minutes=rnd.randint(3, 50)))) for i in range(1, 11)])
    s = get_settings(con)

    phone_n, plate_n = 8030000000, 100
    for crew_name, people in CREWS.items():
        created = launch_start if crew_name != "Lugbe Express" else day_start(now) - timedelta(days=4)
        crew_id = con.execute("INSERT INTO crews (name, created_at) VALUES (?,?)", (crew_name, ts(created))).lastrowid
        for pos, (name, area) in enumerate(people, 1):
            phone_n += rnd.randint(1000, 90000)
            plate_n += rnd.randint(3, 40)
            con.execute("INSERT INTO drivers (name, phone, plate, area, crew_id, rotation_pos, joined_at, created_at) "
                        "VALUES (?,?,?,?,?,?,?,?)",
                        (name, "0" + str(phone_n), f"ABJ-{plate_n}{rnd.choice('ABCDEFGHJK')}{rnd.choice('ABCDEFGHJK')}",
                         area, crew_id, pos, ts(created), ts(created)))
    for name, area, days in WAITING:
        phone_n += rnd.randint(1000, 90000)
        plate_n += rnd.randint(3, 40)
        when = now - timedelta(days=days, hours=rnd.randint(1, 8))
        con.execute("INSERT INTO drivers (name, phone, plate, area, waiting_since, created_at) VALUES (?,?,?,?,?,?)",
                    (name, "0" + str(phone_n), f"ABJ-{plate_n}KC", area, ts(when), ts(when)))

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
                              ended_at=at + timedelta(minutes=rnd.randint(32, 58)))
            if took_tab and not (d["name"] == "Emeka Nwankwo" and day == yesterday):
                tab = one(con, "SELECT * FROM tabs WHERE driver_id = ? AND status = 'open'", d["id"])
                pay_at = day + timedelta(hours=rnd.randint(19, 23), minutes=rnd.randint(0, 58))
                if tab and (not is_today or pay_at < now):
                    repay_tab(con, pay_at, tab["id"])
        # a few walk-in customers each day
        for _ in range(rnd.randint(3, 7)):
            at = day + timedelta(minutes=rnd.randint(420, 1260))
            if not is_today or at < now - timedelta(minutes=50):
                con.execute("INSERT INTO sessions (charger_id, mode, amount, started_at, ended_at) VALUES (?, 'walkin', ?, ?, ?)",
                            (rnd.randint(1, 10), s["price_per_charge"], ts(at), ts(at + timedelta(minutes=45))))
        day += timedelta(days=1)

    # what is happening on the forecourt right now
    live = [(1, "Abdullahi Bello", "paid", 24), (2, "Kelechi Okoro", "paid", 11), (5, "Tunde Adeyemi", "paid", 37),
            (7, None, "walkin", 18)]
    for bay, name, mode, mins in live:
        at = now - timedelta(minutes=mins)
        driver = by_name.get(name)
        record_charge(con, driver, mode, at, bay, s)
        con.execute("UPDATE chargers SET status = 'charging', since = ? WHERE id = ?", (ts(at), bay))
    for d in drivers:
        if usable_free_day(con, d["id"], now, s) and not one(con, "SELECT 1 FROM sessions WHERE driver_id = ? AND ended_at IS NULL", d["id"]):
            free_bay = scalar(con, "SELECT id FROM chargers WHERE status = 'idle' AND id NOT IN (9) ORDER BY id LIMIT 1")
            if free_bay:
                at = now - timedelta(minutes=rnd.randint(5, 30))
                record_charge(con, d, "free", at, free_bay, s)
                con.execute("UPDATE chargers SET status = 'charging', since = ? WHERE id = ?", (ts(at), free_bay))
            break
    con.execute("UPDATE chargers SET status = 'offline', note = 'Stopped mid-charge, fault logged', since = ? WHERE id = 9",
                (ts(now - timedelta(minutes=95)),))
    sweep(con, now, s)


def init_db(reset=False):
    if reset and os.path.exists(DB_PATH):
        os.remove(DB_PATH)
    if not os.path.exists(DB_PATH):
        con = connect()
        try:
            seed(con, now_local())
            con.commit()
        except Exception:
            con.close()
            os.remove(DB_PATH)
            raise
        con.close()
        print("Created a fresh database with demo data.")


# ---------------------------------------------------------------- HTTP

ROUTES = []


def route(method, pattern):
    def wrap(fn):
        ROUTES.append((method, re.compile("^" + pattern + "$"), fn))
        return fn
    return wrap


@route("GET", r"/api/drivers")
def api_drivers(con, now, m, body):
    rows = con.execute("SELECT d.id, d.name, c.name AS crew FROM drivers d LEFT JOIN crews c ON c.id = d.crew_id "
                       "ORDER BY c.name IS NULL, c.name, d.name").fetchall()
    return [{"id": r["id"], "name": r["name"], "crew": r["crew"] or "Waiting list"} for r in rows]


@route("GET", r"/api/driver/(\d+)")
def api_driver(con, now, m, body):
    return driver_view(con, now, int(m.group(1)))


@route("POST", r"/api/driver/(\d+)/tabs/(\d+)/repay")
def api_driver_repay(con, now, m, body):
    # Demo only: in production this is confirmed by the payment provider's webhook, not by the driver.
    return repay_tab(con, now, int(m.group(2)), driver_id=int(m.group(1)))


@route("GET", r"/api/admin/overview")
def api_overview(con, now, m, body):
    return admin_view(con, now)


@route("POST", r"/api/admin/charges")
def api_start(con, now, m, body):
    driver_id = body.get("driver_id")
    return start_charge(con, now, int(body.get("charger_id") or 0), int(driver_id) if driver_id else None,
                        body.get("mode") or "paid")


@route("POST", r"/api/admin/chargers/(\d+)/end")
def api_end(con, now, m, body):
    return end_charge(con, now, int(m.group(1)))


@route("POST", r"/api/admin/chargers/(\d+)/status")
def api_charger_status(con, now, m, body):
    return set_charger(con, now, int(m.group(1)), body.get("status"), (body.get("note") or "").strip()[:120] or None)


@route("POST", r"/api/admin/tabs/(\d+)/repay")
def api_admin_repay(con, now, m, body):
    return repay_tab(con, now, int(m.group(1)))


@route("POST", r"/api/admin/tabs/(\d+)/deduct")
def api_deduct(con, now, m, body):
    return deduct_tab(con, now, int(m.group(1)))


@route("POST", r"/api/admin/drivers")
def api_register(con, now, m, body):
    return register_driver(con, now, body)


@route("POST", r"/api/admin/drivers/(\d+)/place")
def api_place(con, now, m, body):
    return place_driver(con, now, int(m.group(1)), int(body.get("crew_id") or 0))


@route("POST", r"/api/admin/crews")
def api_crew(con, now, m, body):
    return create_crew(con, now, body)


@route("POST", r"/api/admin/reset-demo")
def api_reset(con, now, m, body):
    return {"reset": True}  # handled specially below


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            return
        super().log_message(fmt, *args)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def handle_api(self, method):
        path = urlparse(self.path).path
        body = {}
        if method == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            if length > 100_000:
                return self.send_json(413, {"error": "Request too large."})
            if length:
                try:
                    body = json.loads(self.rfile.read(length) or b"{}")
                except ValueError:
                    return self.send_json(400, {"error": "Bad JSON."})
        for m_, pattern, fn in ROUTES:
            match = pattern.match(path)
            if m_ == method and match:
                with LOCK:
                    if fn is api_reset:
                        init_db(reset=True)
                        return self.send_json(200, {"reset": True})
                    con = connect()
                    try:
                        now = now_local()
                        sweep(con, now)
                        result = fn(con, now, match, body)
                        con.commit()
                        return self.send_json(200, result)
                    except AppError as e:
                        con.rollback()
                        return self.send_json(e.status, {"error": str(e)})
                    except Exception as e:  # keep the server alive and say what broke
                        con.rollback()
                        print("Error:", repr(e), file=sys.stderr)
                        return self.send_json(500, {"error": "Something went wrong on the server."})
                    finally:
                        con.close()
        return self.send_json(404, {"error": "Not found."})

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self.handle_api("GET")
        return super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/"):
            return self.handle_api("POST")
        self.send_error(405)


def main():
    ap = argparse.ArgumentParser(description="Ajo Charge local server")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8000)))
    ap.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to open it to phones on the same Wi-Fi")
    ap.add_argument("--reset", action="store_true", help="wipe the database and reload demo data")
    args = ap.parse_args()
    init_db(reset=args.reset)
    server = ThreadingHTTPServer((args.host, args.port), functools.partial(Handler, directory=STATIC))
    shown = "localhost" if args.host in ("127.0.0.1", "0.0.0.0") else args.host
    print(f"Ajo Charge is running.\n  Driver app:      http://{shown}:{args.port}/driver.html\n"
          f"  Admin dashboard: http://{shown}:{args.port}/admin.html\nPress Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
