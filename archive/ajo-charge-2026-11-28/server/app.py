#!/usr/bin/env python3
"""
Ajo Charge server: the JSON API and the built website.

Plain Python 3.9+, nothing to install.

    python3 server/app.py             serve on http://localhost:8000
    python3 server/app.py --reset     wipe the database and load fresh sample data
    python3 server/app.py --dev       API only, for `npm run dev` (the site runs on :5173)
"""
import argparse
import os
from http.server import ThreadingHTTPServer

from ajo.config import ADMIN_EMAIL, DB_PATH, DEMO_DRIVER_PIN, USING_DEMO_ADMIN
from ajo.seed import init_db
from ajo.web import Handler


def main():
    ap = argparse.ArgumentParser(description="Ajo Charge server")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8000)))
    ap.add_argument("--host", default="127.0.0.1", help="use 0.0.0.0 to open it to phones on the same Wi-Fi")
    ap.add_argument("--reset", action="store_true", help="wipe the database and reload the sample data")
    ap.add_argument("--dev", action="store_true", help="API only: the website is served by Vite on :5173")
    args = ap.parse_args()

    if init_db(reset=args.reset):
        print(f"Created a fresh database with sample data: {os.path.relpath(DB_PATH)}", flush=True)
        if USING_DEMO_ADMIN:
            print(f"  Staff sign-in: {ADMIN_EMAIL} (password in README)  ·  Sample drivers' PIN: {DEMO_DRIVER_PIN}",
                  flush=True)

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    host = "localhost" if args.host in ("127.0.0.1", "0.0.0.0") else args.host
    if args.dev:
        print(f"Ajo Charge API is running on http://{host}:{args.port}/api", flush=True)
    else:
        base = f"http://{host}:{args.port}"
        print(f"Ajo Charge is running.\n  Website:         {base}/\n  Driver app:      {base}/driver\n"
              f"  Admin dashboard: {base}/admin\nPress Ctrl+C to stop.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
