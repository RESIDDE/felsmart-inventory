"""Paths, programme rules and account defaults."""
import os

SERVER_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROJECT_DIR = os.path.dirname(SERVER_DIR)
DATA_DIR = os.path.join(SERVER_DIR, "data")
DB_PATH = os.environ.get("AJO_DB_PATH", os.path.join(DATA_DIR, "ajo_charge.db"))
DIST_DIR = os.path.join(PROJECT_DIR, "dist")  # built website (npm run build)

# Starting price per 1% of battery charged (naira), for new databases.
# After that, prices are changed in Admin -> Settings.
DEFAULT_RATES = {"driver": 300, "customer": 400}

# Programme rules: the starting values. Admins can change them in Admin -> Settings.
DEFAULT_SETTINGS = {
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
    "customer_reward_every": 5,   # regular customers: 1 free charge after this many paid charges
    "customer_reward_expiry_days": 90,  # 0 = customer rewards never expire
}
INT_SETTINGS = set(DEFAULT_SETTINGS)

# What admins may set each rule to: (lowest, highest, label, group)
RULE_LIMITS = {
    "launch_rate": (1, 50, "Paid charges per free charge (Launch Season)", "crew"),
    "standard_rate": (1, 50, "Paid charges per free charge (after Launch Season)", "crew"),
    "season_weeks": (1, 104, "Launch Season length (weeks)", "crew"),
    "free_day_charges": (1, 10, "Free charges in a Free Charge Day", "crew"),
    "free_day_valid_days": (1, 60, "Days to use a Free Charge Day", "crew"),
    "weekly_target": (0, 100, "Paid charges in 7 days to keep your turn", "crew"),
    "crew_size": (2, 20, "Drivers per crew", "crew"),
    "tab_min_members": (1, 20, "Members before Crew Tab opens", "tab"),
    "tab_limit": (0, 5, "Crew Tab charges per day (new drivers)", "tab"),
    "tab_trusted_limit": (0, 10, "Crew Tab charges per day (trusted drivers)", "tab"),
    "trusted_after_days": (1, 365, "On-time repayments to become trusted", "tab"),
    "suspension_days": (0, 365, "Days Crew Tab pauses after a missed repayment", "tab"),
    "max_defaults": (1, 10, "Missed repayments before Crew Tab closes", "tab"),
    "customer_reward_every": (2, 50, "Paid charges per free charge", "customer"),
    "customer_reward_expiry_days": (0, 730, "Days before a free charge expires (0 = never)", "customer"),
}

# Letterhead on exported reports. Admins fill these in under Settings -> Company details.
DEFAULT_COMPANY = {
    "name": "Felsmart New Energy Mobility Ltd.",
    "address": "",
    "phone": "",
    "email": "",
    "website": "",
}

# First staff account, created when the database is created.
# Set AJO_ADMIN_EMAIL / AJO_ADMIN_PASSWORD before the first run to choose your own.
DEMO_ADMIN_EMAIL = "admin@felsmart.com"
DEMO_ADMIN_PASSWORD = "felsmart2026"
ADMIN_EMAIL = os.environ.get("AJO_ADMIN_EMAIL", DEMO_ADMIN_EMAIL).strip().lower()
ADMIN_PASSWORD = os.environ.get("AJO_ADMIN_PASSWORD", DEMO_ADMIN_PASSWORD)
USING_DEMO_ADMIN = ADMIN_EMAIL == DEMO_ADMIN_EMAIL and ADMIN_PASSWORD == DEMO_ADMIN_PASSWORD

# Every sample driver signs in with this PIN.
DEMO_DRIVER_PIN = "1234"

# Sign-in sessions
DRIVER_SESSION_DAYS = 30
STAFF_SESSION_HOURS = 12
DRIVER_COOKIE = "ajo_driver"
STAFF_COOKIE = "ajo_staff"
# Set AJO_SECURE_COOKIES=1 when the site is served over HTTPS.
SECURE_COOKIES = os.environ.get("AJO_SECURE_COOKIES") == "1"
