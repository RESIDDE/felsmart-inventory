"""JSON API. Every route says who may call it: anyone, a signed-in driver, or signed-in staff."""
import re

from . import actions, activity, auth, configure, customers, passes, pricing, reports, views
from .config import DRIVER_COOKIE, STAFF_COOKIE
from .db import AppError, one
from .seed import reset_demo

ROUTES = []
PUBLIC, DRIVER, STAFF = "public", "driver", "staff"


class Ctx:
    """What a route handler gets: the open database, the time, URL parts, the JSON body and the caller."""

    def __init__(self, con, now, match, body, user_id, token, client, query=None):
        self.con, self.now, self.match, self.body = con, now, match, body
        self.query = query or {}
        self.user_id, self.token, self.client = user_id, token, client
        self.cookies = []  # (name, value, max_age) to send back

    def arg(self, i):
        return int(self.match.group(i))


def route(method, pattern, who):
    def wrap(fn):
        ROUTES.append((method, re.compile("^" + pattern + "$"), who, fn))
        return fn
    return wrap


def find(method, path):
    """Return (who, handler, match) for a request, or None."""
    for m, pattern, who, fn in ROUTES:
        match = pattern.match(path)
        if m == method and match:
            return who, fn, match
    return None


# ---------------------------------------------------------------- public


@route("GET", r"/api/public/info", PUBLIC)
def public_info(c):
    return views.public_info(c.con, c.now)


@route("GET", r"/api/public/demo-accounts", PUBLIC)
def demo_accounts(c):
    return views.demo_accounts(c.con)


# ---------------------------------------------------------------- driver app


@route("POST", r"/api/driver/login", PUBLIC)
def driver_login(c):
    driver_id = auth.driver_login(c.con, c.body.get("phone"), c.body.get("pin"), c.client)
    token, age = auth.create_session(c.con, "driver", driver_id, c.now)
    c.cookies.append((DRIVER_COOKIE, token, age))
    return {"ok": True}


@route("POST", r"/api/driver/logout", PUBLIC)
def driver_logout(c):
    auth.end_session(c.con, c.token)
    c.cookies.append((DRIVER_COOKIE, "", 0))
    return {"ok": True}


@route("GET", r"/api/driver/me", DRIVER)
def driver_me(c):
    return views.driver_view(c.con, c.now, c.user_id)


@route("POST", r"/api/driver/tabs/(\d+)/repay", DRIVER)
def driver_repay(c):
    # Demo only: in production the payment provider confirms this (e.g. a Paystack webhook), not the driver.
    return actions.repay_tab(c.con, c.now, c.arg(1), driver_id=c.user_id)


@route("POST", r"/api/driver/pin", DRIVER)
def driver_pin(c):
    return actions.change_driver_pin(c.con, c.now, c.user_id, c.body)


@route("GET", r"/api/driver/pass", DRIVER)
def driver_pass(c):
    # The QR code the driver shows the attendant. It changes every 30 seconds.
    return passes.make_pass(c.con, c.user_id)


# ---------------------------------------------------------------- admin dashboard


@route("POST", r"/api/admin/login", PUBLIC)
def staff_login(c):
    staff_id = auth.staff_login(c.con, c.body.get("email"), c.body.get("password"), c.client)
    token, age = auth.create_session(c.con, "staff", staff_id, c.now)
    name = one(c.con, "SELECT name FROM staff WHERE id = ?", staff_id)["name"]
    activity.log(c.con, c.now, "staff.signin", f"{name} signed in to the admin dashboard", actor=name)
    c.cookies.append((STAFF_COOKIE, token, age))
    return {"ok": True}


@route("POST", r"/api/admin/logout", PUBLIC)
def staff_logout(c):
    auth.end_session(c.con, c.token)
    c.cookies.append((STAFF_COOKIE, "", 0))
    return {"ok": True}


@route("GET", r"/api/admin/me", STAFF)
def staff_me(c):
    row = one(c.con, "SELECT id, name, email FROM staff WHERE id = ?", c.user_id)
    counts = one(c.con, "SELECT (SELECT COUNT(*) FROM tabs WHERE status = 'overdue') AS overdue, "
                        "(SELECT COUNT(*) FROM drivers WHERE crew_id IS NULL) AS waiting, "
                        "(SELECT COUNT(*) FROM chargers WHERE status = 'offline') AS offline")
    return {"id": row["id"], "name": row["name"], "email": row["email"], "counts": dict(counts)}


@route("GET", r"/api/admin/overview", STAFF)
def overview(c):
    return views.admin_overview(c.con, c.now)


@route("POST", r"/api/admin/scan", STAFF)
def scan(c):
    """Look up a driver by QR code (token), phone number, or id, and say what to do next."""
    if c.body.get("token"):
        driver_id = passes.read_pass(c.con, c.body["token"])
    elif c.body.get("phone"):
        row = one(c.con, "SELECT id FROM drivers WHERE phone = ?", auth.normalise_phone(c.body["phone"]))
        if not row:
            raise AppError("No driver has that phone number.", 404)
        driver_id = row["id"]
    else:
        try:
            driver_id = int(c.body.get("driver_id") or 0)
        except (TypeError, ValueError):
            raise AppError("Scan a QR code or enter a phone number.")
    return views.scan_view(c.con, c.now, driver_id)


@route("GET", r"/api/admin/chargers", STAFF)
def chargers(c):
    return views.admin_chargers(c.con, c.now)


@route("POST", r"/api/admin/charges", STAFF)
def start_charge(c):
    driver_id = c.body.get("driver_id")
    try:
        charger_id = int(c.body.get("charger_id") or 0)
        driver_id = int(driver_id) if driver_id else None
    except (TypeError, ValueError):
        raise AppError("Choose a bay and a driver.")
    return actions.start_charge(c.con, c.now, charger_id, driver_id, c.body.get("mode") or "paid",
                                customer_phone=c.body.get("customer_phone"), customer_name=c.body.get("customer_name"),
                                start_pct=c.body.get("start_pct"))


@route("POST", r"/api/admin/chargers/(\d+)/end", STAFF)
def end_charge(c):
    return actions.end_charge(c.con, c.now, c.arg(1), c.body.get("end_pct"))


@route("POST", r"/api/admin/chargers/(\d+)/status", STAFF)
def charger_status(c):
    note = (c.body.get("note") or "").strip()[:120] or None
    return actions.set_charger(c.con, c.now, c.arg(1), c.body.get("status"), note)


@route("GET", r"/api/admin/crews", STAFF)
def crews(c):
    return views.admin_crews(c.con, c.now)


@route("POST", r"/api/admin/crews", STAFF)
def create_crew(c):
    return actions.create_crew(c.con, c.now, c.body)


@route("GET", r"/api/admin/tabs", STAFF)
def tabs(c):
    return views.admin_tabs(c.con, c.now)


@route("POST", r"/api/admin/tabs/(\d+)/repay", STAFF)
def admin_repay(c):
    return actions.repay_tab(c.con, c.now, c.arg(1))


@route("POST", r"/api/admin/tabs/(\d+)/deduct", STAFF)
def deduct(c):
    return actions.deduct_tab(c.con, c.now, c.arg(1))


@route("GET", r"/api/admin/drivers", STAFF)
def drivers(c):
    return views.admin_drivers(c.con, c.now)


@route("POST", r"/api/admin/drivers", STAFF)
def register(c):
    return actions.register_driver(c.con, c.now, c.body)


@route("POST", r"/api/admin/drivers/(\d+)/place", STAFF)
def place(c):
    try:
        crew_id = int(c.body.get("crew_id") or 0)
    except (TypeError, ValueError):
        raise AppError("Choose a crew.")
    return actions.place_driver(c.con, c.now, c.arg(1), crew_id)


@route("POST", r"/api/admin/drivers/(\d+)/move", STAFF)
def move(c):
    try:
        crew_id = int(c.body.get("crew_id") or 0)
    except (TypeError, ValueError):
        raise AppError("Choose a crew.")
    return actions.move_driver(c.con, c.now, c.arg(1), crew_id)


@route("POST", r"/api/admin/drivers/(\d+)/remove-from-crew", STAFF)
def remove_from_crew(c):
    return actions.remove_from_crew(c.con, c.now, c.arg(1))


@route("POST", r"/api/admin/drivers/(\d+)/reset-pin", STAFF)
def reset_pin(c):
    return actions.reset_driver_pin(c.con, c.now, c.arg(1))


@route("GET", r"/api/admin/settings", STAFF)
def settings(c):
    return views.admin_settings(c.con, c.now)


# ---------------------------------------------------------------- settings, prices, company


@route("POST", r"/api/admin/settings", STAFF)
def update_settings(c):
    return configure.update_rules(c.con, c.now, c.body.get("changes"))


@route("POST", r"/api/admin/prices", STAFF)
def change_price(c):
    return pricing.change_price(c.con, c.now, c.body)


@route("POST", r"/api/admin/prices/(\d+)/cancel", STAFF)
def cancel_price(c):
    return pricing.cancel_price(c.con, c.now, c.arg(1))


@route("POST", r"/api/admin/prices/sync", STAFF)
def sync_prices(c):
    return pricing.sync_prices(c.con, c.now, c.body)


@route("POST", r"/api/admin/company", STAFF)
def company(c):
    return configure.update_company(c.con, c.now, c.body)


# ---------------------------------------------------------------- regular customers


@route("POST", r"/api/admin/customers/lookup", STAFF)
def customer_lookup(c):
    return customers.customer_view(c.con, c.now, c.body.get("phone"))


@route("GET", r"/api/admin/customers", STAFF)
def customer_list(c):
    return customers.customers_list(c.con, c.now)


@route("POST", r"/api/admin/customers/(\d+)", STAFF)
def customer_rename(c):
    return customers.rename(c.con, c.now, c.arg(1), c.body.get("name"))


# ---------------------------------------------------------------- reports


@route("GET", r"/api/admin/reports", STAFF)
def report(c):
    return reports.build(c.con, c.now, c.query)


@route("POST", r"/api/admin/reset-demo", STAFF)
def reset(c):
    reset_demo(c.con, c.now)
    return {"ok": True}
