"""Sign-in for drivers (phone + PIN) and staff (email + password)."""
import hashlib
import hmac
import re
import secrets
import threading
import time
from datetime import timedelta

from .config import DRIVER_SESSION_DAYS, STAFF_SESSION_HOURS
from .db import AppError, one
from .timeutil import ts

ITERATIONS = 200_000

# ---------------------------------------------------------------- secrets


def hash_secret(secret):
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", secret.encode(), salt, ITERATIONS)
    return f"pbkdf2_sha256${ITERATIONS}${salt.hex()}${digest.hex()}"


def check_secret(secret, stored):
    try:
        _, iterations, salt, digest = stored.split("$")
        test = hashlib.pbkdf2_hmac("sha256", secret.encode(), bytes.fromhex(salt), int(iterations))
        return hmac.compare_digest(test.hex(), digest)
    except (AttributeError, ValueError):
        return False


def new_pin():
    return f"{secrets.randbelow(10_000):04d}"


def normalise_phone(phone):
    """Accept 0803..., 803... or +234803... and store the local 0803... form."""
    digits = re.sub(r"\D", "", phone or "")
    if digits.startswith("234") and len(digits) == 13:
        digits = "0" + digits[3:]
    elif len(digits) == 10 and not digits.startswith("0"):
        digits = "0" + digits
    return digits


def valid_pin(pin):
    return bool(re.fullmatch(r"\d{4}", pin or ""))


# ---------------------------------------------------------------- lockout after repeated failures

MAX_FAILURES = 5
LOCK_SECONDS = 10 * 60
_failures = {}
_failures_lock = threading.Lock()


def _check_locked(key):
    with _failures_lock:
        count, first = _failures.get(key, (0, 0))
        if count >= MAX_FAILURES and time.time() - first < LOCK_SECONDS:
            raise AppError("Too many wrong attempts. Try again in 10 minutes.", 429)
        if time.time() - first >= LOCK_SECONDS:
            _failures.pop(key, None)


def _record_failure(key):
    with _failures_lock:
        count, first = _failures.get(key, (0, time.time()))
        _failures[key] = (count + 1, first)


def _clear_failures(key):
    with _failures_lock:
        _failures.pop(key, None)


# ---------------------------------------------------------------- sessions


def _token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(con, kind, user_id, now):
    token = secrets.token_urlsafe(32)
    life = timedelta(days=DRIVER_SESSION_DAYS) if kind == "driver" else timedelta(hours=STAFF_SESSION_HOURS)
    con.execute("DELETE FROM auth_sessions WHERE expires_at < ?", (ts(now),))
    con.execute("INSERT INTO auth_sessions (token_hash, kind, user_id, created_at, expires_at) VALUES (?,?,?,?,?)",
                (_token_hash(token), kind, user_id, ts(now), ts(now + life)))
    return token, int(life.total_seconds())


def session_user(con, kind, token, now):
    """Return the user id for a valid session token, or None."""
    if not token:
        return None
    row = one(con, "SELECT user_id FROM auth_sessions WHERE token_hash = ? AND kind = ? AND expires_at > ?",
              _token_hash(token), kind, ts(now))
    return row["user_id"] if row else None


def end_session(con, token):
    if token:
        con.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (_token_hash(token),))


# ---------------------------------------------------------------- sign-in


def driver_login(con, phone, pin, client):
    phone = normalise_phone(phone)
    if not phone or not pin:
        raise AppError("Enter your phone number and PIN.")
    key = ("driver", phone, client)
    _check_locked(key)
    driver = one(con, "SELECT id, pin_hash FROM drivers WHERE phone = ?", phone)
    if not driver or not check_secret(pin, driver["pin_hash"]):
        _record_failure(key)
        raise AppError("That phone number and PIN don't match.", 401)
    _clear_failures(key)
    return driver["id"]


def staff_login(con, email, password, client):
    email = (email or "").strip().lower()
    if not email or not password:
        raise AppError("Enter your email and password.")
    key = ("staff", email, client)
    _check_locked(key)
    staff = one(con, "SELECT id, password_hash FROM staff WHERE email = ?", email)
    if not staff or not check_secret(password, staff["password_hash"]):
        _record_failure(key)
        raise AppError("That email and password don't match.", 401)
    _clear_failures(key)
    return staff["id"]
