"""Reports: everything that happened between two dates, for the Reports page and exported documents."""
from collections import Counter, defaultdict
from datetime import datetime, timedelta

from . import configure, pricing
from .db import AppError
from .timeutil import parse, ts

TYPES = ["paid", "tab", "free", "walkin", "reward"]
TYPE_LABEL = {"paid": "Driver · paid", "tab": "Driver · Crew Tab", "free": "Driver · Free Day",
              "walkin": "Customer · paid", "reward": "Customer · free"}
TAB_LABEL = {"open": "Open", "repaid": "Repaid on time", "overdue": "Overdue", "deducted": "Taken from pot",
             "paid_late": "Paid late"}
DAY = "%d/%m/%Y"


def _date(value, label):
    try:
        return datetime.strptime(value, "%Y-%m-%d")
    except (TypeError, ValueError):
        raise AppError(f"Choose a valid {label} date.")


def _int(value):
    try:
        return int(value) if value else None
    except ValueError:
        raise AppError("Bad filter.")


def _minutes(row, now):
    end = parse(row["ended_at"]) if row["ended_at"] else now
    return max(0, int((end - parse(row["started_at"])).total_seconds() // 60))


def _gained(row):
    """Battery % added by a finished charge (None while it is still charging)."""
    if row["end_pct"] is None or row["start_pct"] is None:
        return None
    return max(0, row["end_pct"] - row["start_pct"])


def _battery(row):
    if row["start_pct"] is None:
        return ""
    return f"{row['start_pct']}% → " + (f"{row['end_pct']}%" if row["end_pct"] is not None else "charging")


def _who(row):
    if row["driver"]:
        return row["driver"]
    if row["cname"] or row["cphone"]:
        return row["cname"] or row["cphone"]
    return "Walk-in customer"


def build(con, now, q):
    start = _date(q.get("from") or (now - timedelta(days=6)).strftime("%Y-%m-%d"), "start")
    end = _date(q.get("to") or now.strftime("%Y-%m-%d"), "end")
    if end < start:
        raise AppError("The end date is before the start date.")
    if (end - start).days > 366:
        raise AppError("Choose a period of one year or less.")
    lo, hi = start, end + timedelta(days=1)
    crew_id, bay = _int(q.get("crew")), _int(q.get("bay"))
    mode = q.get("type") if q.get("type") in TYPES else None

    where, args = ["s.started_at >= ?", "s.started_at < ?"], [ts(lo), ts(hi)]
    if crew_id:
        where.append("s.crew_id = ?"); args.append(crew_id)
    if mode:
        where.append("s.mode = ?"); args.append(mode)
    if bay:
        where.append("s.charger_id = ?"); args.append(bay)
    sessions = con.execute(
        "SELECT s.*, d.name AS driver, c.name AS crew, cu.name AS cname, cu.phone AS cphone FROM sessions s "
        "LEFT JOIN drivers d ON d.id = s.driver_id LEFT JOIN crews c ON c.id = s.crew_id "
        "LEFT JOIN customers cu ON cu.id = s.customer_id "
        f"WHERE {' AND '.join(where)} ORDER BY s.started_at", args).fetchall()

    tab_where, tab_args = ["t.taken_at >= ?", "t.taken_at < ?"], [ts(lo), ts(hi)]
    if crew_id:
        tab_where.append("t.crew_id = ?"); tab_args.append(crew_id)
    tabs = con.execute("SELECT t.*, d.name AS driver, c.name AS crew FROM tabs t JOIN drivers d ON d.id = t.driver_id "
                       f"JOIN crews c ON c.id = t.crew_id WHERE {' AND '.join(tab_where)} ORDER BY t.taken_at", tab_args).fetchall()
    repay_where, repay_args = ["t.settled_at >= ?", "t.settled_at < ?", "t.status IN ('repaid', 'paid_late')"], [ts(lo), ts(hi)]
    if crew_id:
        repay_where.append("t.crew_id = ?"); repay_args.append(crew_id)
    repaid = con.execute(f"SELECT t.* FROM tabs t WHERE {' AND '.join(repay_where)}", repay_args).fetchall()
    if mode and mode != "tab":
        repaid = []

    # ---------------------------------------------------------------- summary
    by_type = Counter(r["mode"] for r in sessions)
    cash_sessions = [r for r in sessions if r["mode"] in ("paid", "walkin")]
    collected = sum(r["amount"] for r in cash_sessions) + sum(t["amount"] for t in repaid)
    free_sessions = [r for r in sessions if r["mode"] in ("free", "reward")]
    # what the free charges would have cost: battery % added x the price per 1% at the time
    free_value = sum((_gained(r) or 0) * r["rate"] for r in free_sessions)
    finished = [g for g in (_gained(r) for r in sessions) if g is not None]
    days = (end - start).days + 1
    minutes = sum(_minutes(r, now) for r in sessions)
    rewards = con.execute("SELECT r.*, cu.name, cu.phone FROM customer_rewards r JOIN customers cu ON cu.id = r.customer_id "
                          "WHERE r.earned_at >= ? AND r.earned_at < ? ORDER BY r.earned_at", (ts(lo), ts(hi))).fetchall()
    fd_where, fd_args = ["f.granted_at >= ?", "f.granted_at < ?"], [ts(lo), ts(hi)]
    if crew_id:
        fd_where.append("f.crew_id = ?"); fd_args.append(crew_id)
    free_days = con.execute("SELECT f.*, d.name AS driver, c.name AS crew FROM free_days f JOIN drivers d ON d.id = f.driver_id "
                            f"JOIN crews c ON c.id = f.crew_id WHERE {' AND '.join(fd_where)} ORDER BY f.granted_at", fd_args).fetchall()

    hour_counts = Counter(parse(r["started_at"]).hour for r in sessions)
    day_counts = Counter(parse(r["started_at"]).strftime(DAY) for r in sessions)
    summary = {
        "charges": len(sessions),
        "per_day": round(len(sessions) / days, 1),
        "hours_charging": round(minutes / 60, 1),
        "battery_added": sum(finished),
        "avg_gain": round(sum(finished) / len(finished)) if finished else 0,
        "collected": collected,
        "charged_value": sum(r["amount"] for r in sessions if r["mode"] in ("paid", "walkin", "tab")),
        "credit_given": sum(t["amount"] for t in tabs),
        "credit_outstanding": sum(t["amount"] for t in tabs if t["status"] in ("open", "overdue")),
        "written_off": sum(t["amount"] for t in tabs if t["status"] == "deducted"),
        "free_given": len(free_sessions),
        "free_value": free_value,
        "drivers_active": len({r["driver_id"] for r in sessions if r["driver_id"]}),
        "customers_active": len({r["customer_id"] for r in sessions if r["customer_id"]}),
        "anonymous_walkins": sum(1 for r in sessions if r["mode"] == "walkin" and not r["customer_id"]),
        "new_customers": con.execute("SELECT COUNT(*) FROM customers WHERE created_at >= ? AND created_at < ?",
                                     (ts(lo), ts(hi))).fetchone()[0],
        "free_days_granted": len(free_days),
        "rewards_earned": len(rewards),
        "rewards_used": sum(1 for r in sessions if r["mode"] == "reward"),
        "busiest_hour": f"{max(hour_counts, key=hour_counts.get):02d}:00" if hour_counts else None,
        "busiest_day": max(day_counts, key=day_counts.get) if day_counts else None,
    }

    # ---------------------------------------------------------------- series
    daily_map = {}
    for i in range(days):
        d = start + timedelta(days=i)
        daily_map[d.strftime("%Y-%m-%d")] = {"date": d.strftime(DAY), "label": d.strftime("%d/%m"),
                                              "counts": {t: 0 for t in TYPES}, "collected": 0}
    for r in sessions:
        k = r["started_at"][:10]
        daily_map[k]["counts"][r["mode"]] += 1
        if r["mode"] in ("paid", "walkin"):
            daily_map[k]["collected"] += r["amount"]
    for t in repaid:
        k = t["settled_at"][:10]
        if k in daily_map:
            daily_map[k]["collected"] += t["amount"]

    heat = [[0] * 24 for _ in range(7)]
    for r in sessions:
        st = parse(r["started_at"])
        heat[st.weekday()][st.hour] += 1

    bay_stats = defaultdict(lambda: {"charges": 0, "minutes": 0})
    for r in sessions:
        bay_stats[r["charger_id"]]["charges"] += 1
        bay_stats[r["charger_id"]]["minutes"] += _minutes(r, now)
    bays = [{"bay": b["id"], **bay_stats[b["id"]]} for b in con.execute("SELECT id FROM chargers ORDER BY id")]

    crews = []
    for c in con.execute("SELECT * FROM crews ORDER BY name"):
        if crew_id and c["id"] != crew_id:
            continue
        cs = [r for r in sessions if r["crew_id"] == c["id"]]
        ct = [t for t in tabs if t["crew_id"] == c["id"]]
        crews.append({"crew": c["name"], "paid": sum(1 for r in cs if r["mode"] in ("paid", "tab")),
                      "free": sum(1 for r in cs if r["mode"] == "free"), "tabs": len(ct),
                      "overdue": sum(1 for t in ct if t["status"] in ("overdue", "deducted", "paid_late")),
                      "free_days": sum(1 for f in free_days if f["crew_id"] == c["id"]),
                      "value": sum(r["amount"] for r in cs)})
    crews.sort(key=lambda x: -x["paid"])

    drv = defaultdict(lambda: {"charges": 0, "paid": 0, "free": 0, "value": 0, "crew": ""})
    cus = defaultdict(lambda: {"visits": 0, "spent": 0, "free": 0, "phone": ""})
    for r in sessions:
        if r["driver_id"]:
            x = drv[r["driver"]]
            x["charges"] += 1; x["value"] += r["amount"]; x["crew"] = r["crew"] or "Waiting list"
            x["paid" if r["mode"] in ("paid", "tab") else "free"] += 1
        elif r["customer_id"]:
            x = cus[r["cname"] or r["cphone"]]
            x["visits"] += 1; x["spent"] += r["amount"]; x["phone"] = r["cphone"]
            x["free"] += 1 if r["mode"] == "reward" else 0
    top_drivers = sorted(({"name": k, **v} for k, v in drv.items()), key=lambda x: (-x["charges"], x["name"]))[:10]
    top_customers = sorted(({"name": k, **v} for k, v in cus.items()), key=lambda x: (-x["visits"], x["name"]))[:10]

    # ---------------------------------------------------------------- detail tables
    def fd_status(f):
        # A Free Day is used on one calendar day (used_date); otherwise it's waiting until it expires.
        if f["used_date"]:
            return "Used"
        return "Expired" if parse(f["expires_at"]) <= now else "Ready"

    tables = {
        "charges": [{"date": parse(r["started_at"]).strftime(DAY), "time": parse(r["started_at"]).strftime("%H:%M"),
                     "bay": r["charger_id"], "who": _who(r),
                     "kind": "Driver" if r["driver_id"] else "Customer" if r["customer_id"] else "Walk-in",
                     "crew": r["crew"] or "", "type": TYPE_LABEL[r["mode"]],
                     "battery": _battery(r), "added": f"+{_gained(r)}%" if _gained(r) is not None else "",
                     "rate": "" if r["mode"] in ("free", "reward") else r["rate"],
                     "amount": "" if r["ended_at"] is None else r["amount"],
                     "minutes": _minutes(r, now), "live": r["ended_at"] is None} for r in sessions],
        "tabs": [{"date": parse(t["taken_at"]).strftime(DAY), "time": parse(t["taken_at"]).strftime("%H:%M"),
                  "driver": t["driver"], "crew": t["crew"], "amount": t["amount"], "status": TAB_LABEL[t["status"]],
                  "settled": parse(t["settled_at"]).strftime("%d/%m %H:%M") if t["settled_at"] else ""} for t in tabs],
        "free_days": [{"date": parse(f["granted_at"]).strftime(DAY), "driver": f["driver"], "crew": f["crew"],
                       "source": "Full Crew Bonus" if f["source"] == "bonus" else "Crew pot",
                       "used": f["charges_used"], "expires": parse(f["expires_at"]).strftime(DAY),
                       "status": fd_status(f)} for f in free_days],
        "rewards": [{"date": parse(r["earned_at"]).strftime(DAY), "customer": r["name"] or r["phone"], "phone": r["phone"],
                     "expires": parse(r["expires_at"]).strftime(DAY) if r["expires_at"] else "Never",
                     "used": parse(r["used_at"]).strftime(DAY) if r["used_at"] else "",
                     "status": "Used" if r["used_at"] else "Expired" if r["expires_at"] and parse(r["expires_at"]) <= now else "Ready"}
                    for r in rewards],
        "activity": [{"date": parse(a["at"]).strftime(DAY), "time": parse(a["at"]).strftime("%H:%M"), "who": a["actor"],
                      "action": a["action"].split(".")[0].replace("freeday", "Free Day").replace("demo", "system").capitalize(),
                      "summary": a["summary"]}
                     for a in con.execute("SELECT * FROM activity WHERE at >= ? AND at < ? ORDER BY at DESC, id DESC",
                                          (ts(lo), ts(hi)))],
        "prices": [{"date": parse(p["effective_from"]).strftime(DAY + " %H:%M"), "for": pricing.LABEL[p["audience"]],
                    "amount": p["amount"], "note": p["note"] or ""}
                   for p in con.execute("SELECT * FROM prices WHERE effective_from < ? ORDER BY effective_from DESC, id DESC",
                                        (ts(hi),))],
    }

    crew_name = next((c["crew"] for c in crews if crew_id), None) if crew_id else None
    return {
        "range": {"from": start.strftime("%Y-%m-%d"), "to": end.strftime("%Y-%m-%d"), "days": days,
                  "label": f"{start.strftime(DAY)} – {end.strftime(DAY)}" if days > 1 else start.strftime(DAY)},
        "filters": {"crew": crew_name, "type": TYPE_LABEL.get(mode), "bay": bay},
        "generated": now.strftime(DAY + " %H:%M"),
        "company": configure.company(con),
        "prices": pricing.prices_now(con, now),
        "summary": summary,
        "by_type": {t: by_type.get(t, 0) for t in TYPES},
        "type_labels": TYPE_LABEL,
        "daily": list(daily_map.values()),
        "heat": heat,
        "bays": bays,
        "crews": crews,
        "top_drivers": top_drivers,
        "top_customers": top_customers,
        "tables": tables,
        "options": {"crews": [{"id": c["id"], "name": c["name"]} for c in con.execute("SELECT id, name FROM crews ORDER BY name")],
                    "bays": [r["id"] for r in con.execute("SELECT id FROM chargers ORDER BY id")]},
    }
