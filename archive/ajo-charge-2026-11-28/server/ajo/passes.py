"""Driver QR passes: a short signed code that changes every 30 seconds.

A pass is "AJ" + base32(driver id (3 bytes) + signature (5 bytes)) = 15 characters.
That is short enough for a small, clean QR code (25 x 25) with room for a logo in the middle.
The signature covers the driver id and the current 30-second window, so a screenshot stops
working about a minute later.
"""
import base64
import binascii
import hashlib
import hmac
import secrets
import time

from .db import AppError, one

WINDOW = 30          # seconds each code lasts
GRACE_WINDOWS = 2    # also accept the previous two codes, so a code that changes mid-scan still works
PREFIX = "AJ"


def _key(con):
    row = one(con, "SELECT value FROM secrets WHERE name = 'pass_key'")
    if row:
        return bytes.fromhex(row["value"])
    key = secrets.token_bytes(32)
    con.execute("INSERT INTO secrets (name, value) VALUES ('pass_key', ?)", (key.hex(),))
    return key


def _sign(key, driver_id, window):
    return hmac.new(key, f"{driver_id}:{window}".encode(), hashlib.sha256).digest()[:5]


def make_pass(con, driver_id):
    now = time.time()
    window = int(now) // WINDOW
    raw = driver_id.to_bytes(3, "big") + _sign(_key(con), driver_id, window)
    token = PREFIX + base64.b32encode(raw).decode().rstrip("=")
    return {"token": token, "expires_in": WINDOW - int(now) % WINDOW, "window": WINDOW}


def read_pass(con, token):
    """Return the driver id for a valid pass, or raise an error the attendant can act on."""
    token = (token or "").strip().upper()
    if not token.startswith(PREFIX) or len(token) != 15:
        raise AppError("That isn't an Ajo Charge QR code.")
    try:
        raw = base64.b32decode(token[len(PREFIX):] + "===")
    except (binascii.Error, ValueError):
        raise AppError("That isn't an Ajo Charge QR code.")
    driver_id, mac = int.from_bytes(raw[:3], "big"), raw[3:]
    key = _key(con)
    window = int(time.time()) // WINDOW
    for back in range(GRACE_WINDOWS + 1):
        if hmac.compare_digest(mac, _sign(key, driver_id, window - back)):
            return driver_id
    raise AppError("This QR code has expired. Ask the driver to open their QR code again.")
