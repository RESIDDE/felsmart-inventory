"""Prices per 1% of battery charged: one rate for crew drivers, one for regular customers, each with a history.

A price row takes effect at `effective_from`. Rows in the future are scheduled changes.
Each charge stores the rate it was charged at, so changing a price never rewrites history.
A charge costs (battery % at the end - battery % at the start) x rate.
"""
from datetime import datetime

from . import activity
from .config import DEFAULT_RATES
from .db import AppError, one
from .timeutil import parse, ts

AUDIENCES = ("driver", "customer")
LABEL = {"driver": "Crew drivers", "customer": "Regular customers"}


def price_at(con, audience, at):
    row = one(con, "SELECT amount FROM prices WHERE audience = ? AND effective_from <= ? "
                   "ORDER BY effective_from DESC, id DESC LIMIT 1", audience, ts(at))
    return row["amount"] if row else DEFAULT_RATES[audience]


def prices_now(con, now):
    return {a: price_at(con, a, now) for a in AUDIENCES}


def _since(con, audience, now):
    row = one(con, "SELECT effective_from FROM prices WHERE audience = ? AND effective_from <= ? "
                   "ORDER BY effective_from DESC, id DESC LIMIT 1", audience, ts(now))
    return row["effective_from"] if row else None


def prices_view(con, now):
    current = {a: {"amount": price_at(con, a, now), "since": _nice(_since(con, a, now)), "label": LABEL[a]}
               for a in AUDIENCES}
    scheduled = [{"id": r["id"], "audience": r["audience"], "label": LABEL[r["audience"]], "amount": r["amount"],
                  "from": _nice(r["effective_from"])}
                 for r in con.execute("SELECT * FROM prices WHERE effective_from > ? ORDER BY effective_from", (ts(now),))]
    history = [{"id": r["id"], "audience": r["audience"], "label": LABEL[r["audience"]], "amount": r["amount"],
                "from": _nice(r["effective_from"]), "note": r["note"] or ""}
               for r in con.execute("SELECT * FROM prices WHERE effective_from <= ? "
                                    "ORDER BY effective_from DESC, id DESC LIMIT 20", (ts(now),))]
    return {"current": current, "scheduled": scheduled, "history": history,
            "in_sync": current["driver"]["amount"] == current["customer"]["amount"]}


def _nice(s):
    return parse(s).strftime("%d/%m/%Y %H:%M") if s else None


def _amount(value):
    try:
        amount = int(str(value).replace(",", "").replace("₦", "").strip())
    except (TypeError, ValueError):
        raise AppError("Enter the price per 1% as a number, like 300.")
    if not 10 <= amount <= 10_000:
        raise AppError("The price per 1% must be between ₦10 and ₦10,000.")
    return amount


def _start(value, now):
    """'now' or a local date-time like 2026-12-01T06:00 (from a datetime-local input)."""
    if not value or value == "now":
        return now
    try:
        start = datetime.strptime(value[:16], "%Y-%m-%dT%H:%M")
    except ValueError:
        raise AppError("Choose a valid start date and time.")
    if start < now.replace(second=0):
        raise AppError("The start time is in the past. Choose 'Now' or a future date.")
    return start


def change_price(con, now, body):
    audience = body.get("audience")
    targets = AUDIENCES if audience == "both" else (audience,) if audience in AUDIENCES else None
    if not targets:
        raise AppError("Choose who the price is for.")
    amount = _amount(body.get("amount"))
    start = _start(body.get("start"), now)
    for a in targets:
        old = price_at(con, a, start)
        cur = con.execute("INSERT INTO prices (audience, amount, effective_from, created_at, note) VALUES (?,?,?,?,?)",
                          (a, amount, ts(start), ts(now), f"was {activity.naira(old)}"))
        when = "from now" if start == now else f"from {start.strftime('%d/%m/%Y %H:%M')}"
        activity.log(con, now, "price.scheduled" if start > now else "price.changed",
                     f"{LABEL[a]} price set to {activity.naira(amount)} per 1% {when} (was {activity.naira(old)})",
                     "price", cur.lastrowid)
    return {"ok": True}


def cancel_price(con, now, price_id):
    row = one(con, "SELECT * FROM prices WHERE id = ?", price_id)
    if not row:
        raise AppError("Price change not found.", 404)
    if parse(row["effective_from"]) <= now:
        raise AppError("That price has already started. Set a new price instead.")
    con.execute("DELETE FROM prices WHERE id = ?", (price_id,))
    activity.log(con, now, "price.cancelled",
                 f"Cancelled the scheduled {LABEL[row['audience']].lower()} price of {activity.naira(row['amount'])} per 1% "
                 f"(was due {_nice(row['effective_from'])})", "price", price_id)
    return {"ok": True}


def sync_prices(con, now, body):
    """Make both prices the same, starting now. direction: 'driver_to_customer' or 'customer_to_driver'."""
    direction = body.get("direction", "driver_to_customer")
    if direction not in ("driver_to_customer", "customer_to_driver"):
        raise AppError("Choose which price to copy.")
    src, dst = ("driver", "customer") if direction == "driver_to_customer" else ("customer", "driver")
    amount, old = price_at(con, src, now), price_at(con, dst, now)
    if amount == old:
        raise AppError("Both prices are already the same.")
    cur = con.execute("INSERT INTO prices (audience, amount, effective_from, created_at, note) VALUES (?,?,?,?,?)",
                      (dst, amount, ts(now), ts(now), f"synced with {LABEL[src].lower()}"))
    activity.log(con, now, "price.synced",
                 f"Synced prices: {LABEL[dst].lower()} now pay {activity.naira(amount)} per 1% like {LABEL[src].lower()} "
                 f"(was {activity.naira(old)})", "price", cur.lastrowid)
    return {"ok": True, "amount": amount}
