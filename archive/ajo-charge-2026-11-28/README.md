# Ajo Charge

Crew esusu charging and Crew Tab credit for the Felsmart EV charging station.

The project is three separate web apps on one server:

| Address | What it is | Who uses it |
|---|---|---|
| `/` | Public website: how Ajo Charge works | Anyone |
| `/driver` | Driver app: place in line, crew pot, weekly target, Crew Tab | Drivers, signed in with phone number + PIN |
| `/admin` | Admin dashboard: chargers, crews, drivers, Crew Tab ledger | Station staff, signed in with email + password |

## What you need

- **Node.js 20 or newer** (for the website)
- **Python 3.9 or newer** (for the server; it uses no extra packages)

## First-time setup

```bash
npm install
```

## Run it while developing

```bash
npm run dev
```

This starts both halves together:

- the Python API on port 8000
- the website on **http://localhost:5173**, which reloads instantly as you edit files

Open:

- http://localhost:5173: public website
- http://localhost:5173/driver: driver app
- http://localhost:5173/admin: admin dashboard

## Run it the way it will run live

```bash
npm run build   # builds the website into dist/
npm start       # serves the website and API on http://localhost:8000
```

To open the driver app on a phone on the same Wi-Fi, run `python3 server/app.py --host 0.0.0.0`, then go to `http://<your computer's IP>:8000/driver` on the phone.

## Signing in with the sample data

The first run creates `server/data/ajo_charge.db` and fills it with 5 crews, 31 drivers and three weeks of charging history.

- **Admin:** `admin@felsmart.com`, password `felsmart2026`
- **Drivers:** any sample driver's phone number, PIN `1234`. The sign-in page has a menu that fills in a sample driver for you.

While the sample data is loaded, both sign-in pages show these details. To start again from fresh sample data, use **Settings → Reload sample data** in the admin dashboard, or run `npm run reset`.

**Before going live**, choose your own admin login. Set these before the database is first created:

```bash
export AJO_ADMIN_EMAIL="you@yourcompany.com"
export AJO_ADMIN_PASSWORD="a-long-password"
```

## Scanning QR codes

Every driver has a QR code in the driver app: a card on the home page on desktop, and the QR button at the top of the screen on phones. The code changes every 30 seconds, so a screenshot stops working after about a minute.

Attendants open **Admin → Scan** (the orange button) on their phone or the station tablet and point the camera at the driver's code. The app shows whether this charge is **free** (Free Charge Day), **paid**, or **already charging**, plus any Crew Tab the driver owes. The attendant picks the bay, types the car's battery % from its dashboard, and presses one button, and everything is recorded. When the charge ends (on the Chargers page or by scanning again), the attendant types the battery % again and the app shows the amount to collect: battery % added × price per 1%. If a driver can't show their code, the attendant can look them up by phone number on the same page.

Phones only allow a website to use the camera on a secure **https** address (or `localhost`). To scan from a phone, host the site with https, or use a tunnel such as Cloudflare Tunnel while testing.

New drivers are registered from **Admin → Drivers → Register driver**. The dashboard shows their 4-digit PIN once, to hand to the driver. Drivers can change it in the driver app, and staff can reset it.

## Regular customers

Customers who aren't in a crew earn a free charge after every 5 paid charges. Their **phone number is their loyalty card**: no app or sign-in. On **Admin → Scan** the attendant switches to the **Customer** tab, types the phone number, and sees their stamps (●●●○○ 3 of 5) or **Free charge ready**. The **Customers** page lists everyone with their stamps, rewards and spending.

This is completely separate from the crew system: customer charges never count toward crew pots, weekly targets or Crew Tab, and a crew driver's phone number can't be used as a customer.

## Settings and prices

**Admin → Settings** controls everything without touching code:

- **Price per 1% of battery**, with separate prices for crew drivers and regular customers (for example ₦300 and ₦400). A charge costs the battery % it adds × this price: a car going from 20% to 80% adds 60%, so at ₦300 per 1% it costs ₦18,000. Change either price (or both) now, or schedule a change for a future date. **Sync prices** makes them the same. Every change is kept in the price history; past charges, and cars charging when the price changes, keep the price they started at.
- **Customer rewards:** how many paid charges earn a free one, and how many days before it expires (0 = never).
- **Crew and Crew Tab rules**, each with a safe range.
- **Company details** (name, address, phone, email, website) for report letterheads.

## Reports

**Admin → Reports** covers any period (today, 7 days, 30 days, this month or custom dates), filtered by crew, charge type or bay: money collected, credit owed, free charges given, charts, rankings, and every record (charges, Crew Tab, Free Days, customer rewards, the activity log of who did what, and price history).

**Export report** downloads it on the Felsmart letterhead with a logo watermark, as a **PDF** (full report), **Word** document (full report, editable) or **PNG** image (one-page summary). Fill in Company details in Settings first so the letterhead shows your address.

## Project structure

```
felsmart/
├── package.json            scripts and website dependencies
├── vite.config.js          builds the three apps
├── server/                 Python API (no packages needed)
│   ├── app.py              start here: python3 server/app.py
│   └── ajo/
│       ├── config.py       starting rules and their allowed ranges, sign-in settings
│       ├── pricing.py      driver and customer prices, scheduled changes, sync
│       ├── customers.py    regular customers and their rewards
│       ├── configure.py    rule changes and company details from the Settings page
│       ├── reports.py      the Reports page and exports
│       ├── activity.py     the activity log (who did what)
│       ├── rules.py        the esusu pot, Free Days, weekly target, Crew Tab
│       ├── actions.py      what staff and drivers can do
│       ├── views.py        the data each page shows
│       ├── auth.py         PINs, passwords, sessions, lockout after wrong attempts
│       ├── api.py          the list of API routes and who may call each one
│       ├── web.py          HTTP server: API + built website
│       ├── db.py           database tables and helpers
│       └── seed.py         sample data
├── web/                    the website (React)
│   ├── index.html          → public website
│   ├── site/               public website code
│   ├── driver/             DRIVER APP
│   │   ├── index.html
│   │   ├── App.jsx         its pages: /, /crew, /tab, /account, /signin
│   │   ├── Layout.jsx      header and phone tab bar
│   │   ├── session.jsx     sign-in check
│   │   ├── pages/          one file per page
│   │   ├── components/     driver-only cards
│   │   └── driver.css
│   ├── admin/              ADMIN DASHBOARD
│   │   ├── index.html
│   │   ├── App.jsx         its pages: /, /chargers, /crews, /drivers, /crew-tab, /settings, /signin
│   │   ├── Layout.jsx      sidebar and mobile menu
│   │   ├── session.jsx     sign-in check
│   │   ├── pages/          one file per page
│   │   ├── components/     admin-only parts (bays, alerts, forms)
│   │   └── admin.css
│   ├── shared/             used by all three apps
│   │   ├── styles/         design tokens (colours, type) and base styles
│   │   ├── components/     icons, buttons, toasts, sign-in layout
│   │   └── lib/            API client, formatting, hooks
│   └── public/             favicon
└── archive/original-demo/  the first single-file demo, kept for reference
```

The driver app and the admin dashboard are built as separate bundles, so drivers' phones never download admin code. Each has its own sign-in, and a driver's session can't open admin data (or the other way round).

## How the rules work

These are the starting values. Change them any time in **Admin → Settings**.

| Rule | Setting |
|---|---|
| Every 6 paid charges by a crew adds 1 free charge to the crew pot (Launch Season) | `launch_rate` = 6 |
| After Launch Season (13 weeks), the rate becomes 1 free per 8 paid | `standard_rate` = 8 |
| 3 free charges in the pot make one Free Charge Day | `free_day_charges` = 3 |
| The Free Day goes to whoever has waited longest since their last one, provided they made 15 or more paid charges in the last 7 days. A driver below target is skipped but keeps their place in line. | `weekly_target` = 15 |
| A Free Day is used on one day, up to 3 charges, within 7 days | `free_day_valid_days` = 7 |
| Full Crew Bonus: if all 6 members hit the target in a calendar week, the crew earns an extra Free Day | `crew_size` = 6 |
| Crew Tab opens once a crew has 4 members. Each driver can take 1 charge a day on credit, paid back by 11:59 pm. | `tab_min_members`, `tab_limit` |
| After 30 on-time repayments, the limit rises to 2 charges a day | `trusted_after_days`, `tab_trusted_limit` |
| A tab not repaid by midnight becomes overdue and Crew Tab pauses for 30 days. Staff can then take it from the crew pot (1 free charge) or mark it paid late. A second miss closes Crew Tab for good. | `suspension_days`, `max_defaults` |
| Price per 1% of battery added (sample figures) | Settings → Price per 1% of battery (₦300 for crew drivers, ₦400 for customers) |
| Regular customers: 1 free charge after 5 paid ones, expiring after 90 days | `customer_reward_every`, `customer_reward_expiry_days` |

Charges on Crew Tab count as paid charges for the pot and the weekly target. Free charges and regular customers don't.

## Still to do before real drivers use it

- **SMS sign-in.** Drivers sign in with a PIN today. Sending a one-time code by SMS (e.g. Termii) would let drivers reset their own PIN.
- **Real payments.** The driver's Repay button only marks a tab as paid. It should open Paystack, Flutterwave or a bank transfer, and clear the tab only when the payment provider confirms it.
- **Charger connection.** Staff start and end charges by hand. Most DC chargers speak OCPP, which would let charges start, stop and get recorded automatically.
- **Hosting.** Put it behind HTTPS (then set `AJO_SECURE_COOKIES=1`), with daily backups of `server/data/ajo_charge.db`.
