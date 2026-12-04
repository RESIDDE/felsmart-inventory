"""HTTP server: the JSON API under /api, and the built website (dist/) for everything else."""
import json
import os
import sys
import threading
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler
from urllib.parse import parse_qs, urlparse

from . import activity, api, auth
from .config import DIST_DIR, DRIVER_COOKIE, SECURE_COOKIES, STAFF_COOKIE
from .db import AppError, connect
from .rules import sweep
from .timeutil import now_local

LOCK = threading.Lock()  # SQLite + one process: run one request at a time against the database
APPS = ("driver", "admin")  # each is its own single-page app with its own index.html

NOT_BUILT = """<!doctype html><meta charset="utf-8"><title>Ajo Charge</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:80px auto;padding:0 16px;color:#14181F}
code{background:#EEF0EC;padding:2px 6px;border-radius:6px}</style>
<h1>The website isn't built yet</h1>
<p>The API is running. To see the site, either:</p>
<ul><li>run <code>npm run dev</code> and open <a href="http://localhost:5173">localhost:5173</a>, or</li>
<li>run <code>npm run build</code>, then reload this page.</li></ul>"""


class Handler(SimpleHTTPRequestHandler):
    server_version = "AjoCharge"
    sys_version = ""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIST_DIR, **kwargs)

    # ------------------------------------------------------------ helpers

    def log_message(self, fmt, *args):
        line = args[0] if args else ""
        if isinstance(line, str) and ("/api/" in line or "/assets/" in line):
            return
        super().log_message(fmt, *args)

    def end_headers(self):
        path = urlparse(self.path).path
        if path.startswith("/assets/"):
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        super().end_headers()

    def cookie(self, name):
        try:
            jar = SimpleCookie(self.headers.get("Cookie") or "")
        except CookieError:
            return None
        return jar[name].value if name in jar else None

    def send_json(self, status, payload, cookies=()):
        data = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        for name, value, max_age in cookies:
            parts = [f"{name}={value}", "Path=/", "HttpOnly", "SameSite=Lax", f"Max-Age={max_age}"]
            if SECURE_COOKIES:
                parts.append("Secure")
            self.send_header("Set-Cookie", "; ".join(parts))
        self.end_headers()
        self.wfile.write(data)

    def send_html(self, status, html):
        data = html.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ------------------------------------------------------------ API

    def handle_api(self, method):
        parsed = urlparse(self.path)
        path = parsed.path
        query = {k: v[0] for k, v in parse_qs(parsed.query).items()}
        body = {}
        if method == "POST":
            # JSON only: browsers can't send this cross-site without permission, which blocks forged form posts.
            if not (self.headers.get("Content-Type") or "").startswith("application/json"):
                return self.send_json(415, {"error": "Send JSON."})
            length = int(self.headers.get("Content-Length") or 0)
            if length > 100_000:
                return self.send_json(413, {"error": "Request too large."})
            if length:
                try:
                    body = json.loads(self.rfile.read(length) or b"{}")
                except ValueError:
                    return self.send_json(400, {"error": "Bad JSON."})
                if not isinstance(body, dict):
                    return self.send_json(400, {"error": "Bad JSON."})

        found = api.find(method, path)
        if not found:
            return self.send_json(404, {"error": "Not found."})
        who, fn, match = found
        cookie_name = STAFF_COOKIE if path.startswith("/api/admin/") else DRIVER_COOKIE
        token = self.cookie(cookie_name)

        with LOCK:
            con = connect()
            try:
                now = now_local()
                user_id = None
                actor = "System"
                if who != api.PUBLIC:
                    user_id = auth.session_user(con, who, token, now)
                    if not user_id:
                        return self.send_json(401, {"error": "Please sign in."})
                    table = "staff" if who == api.STAFF else "drivers"
                    actor = con.execute(f"SELECT name FROM {table} WHERE id = ?", (user_id,)).fetchone()[0]
                sweep(con, now)
                actor_token = activity.set_actor(actor)   # the activity log records who did each action
                try:
                    ctx = api.Ctx(con, now, match, body, user_id, token, self.client_address[0], query)
                    result = fn(ctx)
                finally:
                    activity.reset_actor(actor_token)
                con.commit()
                return self.send_json(200, result, ctx.cookies)
            except AppError as e:
                con.rollback()
                return self.send_json(e.status, {"error": str(e)})
            except Exception as e:  # keep the server alive and say what broke
                con.rollback()
                print("Error:", repr(e), file=sys.stderr, flush=True)
                return self.send_json(500, {"error": "Something went wrong on the server."})
            finally:
                con.close()

    # ------------------------------------------------------------ website

    def route_static(self):
        """Point self.path at the file to serve. Returns False if the site isn't built."""
        if not os.path.isfile(os.path.join(DIST_DIR, "index.html")):
            return False
        path = urlparse(self.path).path
        local = self.translate_path(path)
        if os.path.isfile(local) or os.path.isfile(os.path.join(local, "index.html")):
            return True
        for app in APPS:
            if path == f"/{app}" or path.startswith(f"/{app}/"):
                self.path = f"/{app}/index.html"  # client-side route inside that app
                return True
        return True  # falls through to a normal 404

    def do_GET(self):
        if self.path.startswith("/api/"):
            return self.handle_api("GET")
        if not self.route_static():
            return self.send_html(503, NOT_BUILT)
        return super().do_GET()

    def do_HEAD(self):
        if self.path.startswith("/api/"):
            return self.send_error(405)
        if not self.route_static():
            return self.send_html(503, NOT_BUILT)
        return super().do_HEAD()

    def do_POST(self):
        if self.path.startswith("/api/"):
            return self.handle_api("POST")
        self.send_error(405)
