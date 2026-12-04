"""Admin settings: programme rules and company details (used on report letterheads)."""
from datetime import timedelta

from . import activity
from .config import DEFAULT_COMPANY, RULE_LIMITS
from .db import AppError, get_settings, scalar
from .timeutil import parse, ts


def company(con):
    out = dict(DEFAULT_COMPANY)
    for r in con.execute("SELECT key, value FROM app_settings WHERE key LIKE 'company_%'"):
        out[r["key"][len("company_"):]] = r["value"]
    return out


def update_company(con, now, body):
    for key in DEFAULT_COMPANY:
        if key not in body:
            continue
        value = (body.get(key) or "").strip()[: 240 if key == "address" else 120]
        if key == "name" and not value:
            raise AppError("Company name is required.")
        con.execute("INSERT INTO app_settings (key, value) VALUES (?, ?) "
                    "ON CONFLICT(key) DO UPDATE SET value = excluded.value", ("company_" + key, value))
    activity.log(con, now, "company.updated", "Updated the company details used on report letterheads")
    return {"ok": True, "company": company(con)}


def rules_view(s):
    return [{"key": k, "label": label, "group": group, "value": s[k], "min": lo, "max": hi}
            for k, (lo, hi, label, group) in RULE_LIMITS.items()]


def update_rules(con, now, changes):
    if not isinstance(changes, dict) or not changes:
        raise AppError("Nothing to change.")
    s = get_settings(con)
    new = dict(s)
    for key, value in changes.items():
        if key not in RULE_LIMITS:
            raise AppError("Unknown setting.")
        lo, hi, label, _ = RULE_LIMITS[key]
        try:
            value = int(str(value).strip())
        except ValueError:
            raise AppError(f"{label}: enter a whole number.")
        if not lo <= value <= hi:
            raise AppError(f"{label} must be between {lo} and {hi}.")
        new[key] = value

    if new["tab_trusted_limit"] < new["tab_limit"]:
        raise AppError("The trusted Crew Tab limit can't be lower than the limit for new drivers.")
    if new["tab_min_members"] > new["crew_size"]:
        raise AppError("Crew Tab can't need more members than a crew can have.")
    biggest = scalar(con, "SELECT MAX(n) FROM (SELECT COUNT(*) AS n FROM drivers WHERE crew_id IS NOT NULL GROUP BY crew_id)") or 0
    if new["crew_size"] < biggest:
        raise AppError(f"A crew already has {biggest} members. Move drivers out before making crews smaller.")

    changed = 0
    for key, (_, _, label, _) in RULE_LIMITS.items():
        if new[key] != s.get(key):
            con.execute("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", (key, str(new[key])))
            activity.log(con, now, "settings.changed", f"{label}: {s.get(key)} → {new[key]}")
            changed += 1
    if new["season_weeks"] != s["season_weeks"]:
        end = parse(s["launch_start"]) + timedelta(weeks=new["season_weeks"])
        con.execute("UPDATE settings SET value = ? WHERE key = 'launch_end'", (ts(end),))
    return {"ok": True, "changed": changed}
