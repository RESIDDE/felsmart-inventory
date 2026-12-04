"""SQLite schema, connection and small query helpers."""
import sqlite3

from .config import DB_PATH, INT_SETTINGS
from .timeutil import parse


class AppError(Exception):
    """An error the user should see, with an HTTP status."""

    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


# Charging data. `reset_demo` drops and rebuilds these tables.
DATA_SCHEMA = """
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
  pin_hash TEXT,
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

-- Price per 1% of battery charged, over time. The newest row whose effective_from has passed is the current rate.
CREATE TABLE prices (
  id INTEGER PRIMARY KEY,
  audience TEXT NOT NULL CHECK (audience IN ('driver', 'customer')),
  amount INTEGER NOT NULL,
  effective_from TEXT NOT NULL,
  created_at TEXT NOT NULL,
  note TEXT
);

-- Regular (non-crew) customers, identified by phone number. Separate from drivers and crews.
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  name TEXT,
  stamps INTEGER NOT NULL DEFAULT 0,          -- paid charges counted toward the next free charge
  created_at TEXT NOT NULL,
  last_visit TEXT
);

-- mode: paid / free / tab are crew drivers; walkin is a paying customer; reward is a customer's free charge
CREATE TABLE sessions (
  id INTEGER PRIMARY KEY,
  charger_id INTEGER NOT NULL REFERENCES chargers(id),
  driver_id INTEGER REFERENCES drivers(id),
  crew_id INTEGER REFERENCES crews(id),
  customer_id INTEGER REFERENCES customers(id),
  mode TEXT NOT NULL CHECK (mode IN ('paid', 'free', 'tab', 'walkin', 'reward')),
  start_pct INTEGER,                          -- battery % when charging started
  end_pct INTEGER,                            -- battery % when it ended (NULL while charging)
  rate INTEGER NOT NULL DEFAULT 0,            -- naira per 1% at the time of the charge
  amount INTEGER NOT NULL,                    -- (end_pct - start_pct) x rate; 0 for free charges and while charging
  started_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE INDEX ix_sessions_driver ON sessions(driver_id, started_at);
CREATE INDEX ix_sessions_customer ON sessions(customer_id, started_at);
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

CREATE TABLE customer_rewards (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  earned_at TEXT NOT NULL,
  expires_at TEXT,                            -- NULL = never expires
  used_at TEXT,
  session_id INTEGER REFERENCES sessions(id)
);

-- Everything that happens on the platform, for the Reports page.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  ref_type TEXT,
  ref_id INTEGER
);
CREATE INDEX ix_activity_at ON activity(at);
"""
DATA_TABLES = ["activity", "customer_rewards", "week_checks", "tabs", "free_days", "sessions", "customers", "prices",
               "chargers", "drivers", "crews", "settings"]
SCHEMA_VERSION = "4"   # bump when DATA_SCHEMA changes; older sample data is rebuilt on start

# Staff accounts and sign-in sessions. These survive a demo reset.
AUTH_SCHEMA = """
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Settings that survive a sample-data reset (company details for report letterheads, schema version).
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('driver', 'staff')),
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
"""


def connect():
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def one(con, sql, *args):
    return con.execute(sql, args).fetchone()


def scalar(con, sql, *args):
    row = con.execute(sql, args).fetchone()
    return row[0] if row else None


def get_settings(con):
    s = {}
    for row in con.execute("SELECT key, value FROM settings"):
        s[row["key"]] = int(row["value"]) if row["key"] in INT_SETTINGS else row["value"]
    return s


def current_rate(s, now):
    return s["launch_rate"] if now < parse(s["launch_end"]) else s["standard_rate"]
