# Felsmart Group ERP

One system for the four businesses in the Felsmart group. Each has its own dashboard, in its own colour, and you
switch between them from the business name at the top of the screen (or the logo at the top of the side bar).
FEL Agro and FEL Properties show their own logo icons there, in the switcher and on the browser tab.

| Business | Colour | Pages |
|---|---|---|
| **Felsmart** (vehicle dealership) | orange | Dashboard · Vehicles · Sources · Customers · Sales · Proforma · Company expenses · Archive · Settings |
| **FEL Sunny** (electronics & appliances) | blue | Dashboard · Products · Sales · Proforma · Purchases · Company expenses · Archive · Settings |
| **FEL Agro** (farming & produce) | green | Dashboard · Farm · Produce · Sales · Proforma · Company expenses · Archive · Settings |
| **FEL Properties** (land, houses & rentals) | violet | Dashboard · Properties · Sales · Rentals · Proforma · Company expenses · Archive · Settings |

Each business is its own company in the system: its own database, stock, customers, invoice/receipt/proforma numbers,
archive, letterhead, bank accounts and settings. Staff accounts are shared: one sign-in works everywhere.

## What each page does

**Every business**
- **Dashboard** (the first page): everything at a glance, and every card opens its page. Headline cards (stock,
  what customers owe, open proformas…), sales and money collected over 6 months as smooth lines (point at a month for
  its figures), money in by week, the business's stock on the sage-green feature card (each dot opens that vehicle,
  product, field or property; the gauge shows sell-through, stock health, farm use or occupancy), this month's money in
  and out, what needs attention (overdue invoices, old stock, low stock, harvests and rent due), the latest sales and
  a top list (best-selling makes, best sellers, produce sold, rent by estate).
- **Sales**: record a sale and its **invoice** is issued; every payment issues a **receipt**. Pick the customer by
  searching name, phone number, email or CUS number, or add a **new customer** right there with all their details. If a
  phone number (or email or name) typed for a new customer is already on record, the form suggests that customer.
  The page shows what's paid, what's owed and what's overdue. Mistakes are **voided** with a reason, never deleted.
- **Proforma**: a priced quote valid for a set number of days. **Turn into sale** issues the invoice at the same prices.
  At Felsmart a proforma can also quote **vehicles that aren't in stock**: *Vehicle not in stock* opens a window to type
  in the make, model, year, trim, colour, condition, VIN (if known), delivery time, other details, how many and the
  price each; *Add to proforma* closes it and puts the vehicle on the proforma (*Edit* opens it again).
  When the customer buys, *Turn into sale* asks which vehicle in stock is the one quoted (it picks the best matches
  for you), so the invoice shows the actual vehicle and its VIN, and it leaves stock.
- **Company expenses**: by month and category. *Record expenses* takes one expense or several at once (*Add another
  expense*), with one date and payment method and an optional title such as "Trip to Apapa port"; they show as one
  entry that opens to list them, and each still counts in its own category. At Felsmart an expense can be tied to a vehicle, at FEL Agro to a
  farm batch, at FEL Properties to a property, so it counts against that one.
- **Archive**: every invoice, receipt and proforma exactly as issued. Open any to **print or save as PDF**.
- **Settings**: company details and logo, **bank accounts** (as many as needed, each set to print on proformas,
  invoices or both), VAT, document terms, expense categories, staff, sample data.

**Felsmart**
- **Vehicles**: everything about each car: VIN (up to 17 characters; the form reads the make and year from it), engine and plate numbers,
  body, colours, specs, mileage in km or miles, battery size, range and health for EVs, features, accident and
  service history, customs status, papers held, keys, warranty, where it's parked, where it came from, and the
  price paid (in dollars or another currency with the exchange rate, or in naira). Cost, expenses and margin per car.
  - **Smart search**: type anything (make, model, VIN or part of it, stock number, colour, feature, source or buyer)
    or plain phrases like *tokunbo SUV under 50m*, *2019-2021 hybrid*, *brand new pickup*, *electric AWD over 60m*.
    The page shows how it read the search.
  - **Search by brand**: one tap on a brand.
  - **Advanced search**: make, model, body, fuel, transmission, drivetrain, condition, colour, source, country,
    location, customs, year range, price range and maximum mileage. Sort by price, year, mileage or newest.
- **Sources**: the companies (exporters, auctions, dealers) and individuals vehicles are bought from. Open one to see
  every car that came from them, what was paid, what they sold for and the profit.
- **Customers**: everyone Felsmart has sold to or quoted (people and companies, with ID or RC numbers), what each
  bought, paid and still owes. Start a sale or proforma for a customer from their page. Every sale and proforma is
  linked to a customer automatically.

**FEL Sunny**
- **Products**: stock levels, cost and selling price, low-stock alerts, stock counts and write-offs.
- **Purchases**: stock bought from suppliers (adds to stock at the new cost), what's still owed to each supplier,
  and paying them. Sales take stock out; voiding a sale puts it back.

**FEL Agro**
- **Farm**: fields, poultry houses and ponds, and each **batch** in them (a crop season, a flock, a pond stocking)
  with its costs, harvests and how many days until harvest.
- **Produce**: what's in store. Harvests put produce in; sales take it out (by the bag, crate, bird or kg);
  losses are recorded with a reason.

**FEL Properties**
- **Properties**: estates and buildings, and every plot, house, flat, shop and office, for sale or for rent.
  Sales can be paid **outright or on an instalment plan** (deposit, then monthly or quarterly instalments); the
  invoice prints the schedule and the Sales page shows who is behind.
- **Rentals**: tenants and leases. **Bill rent** issues the invoice for the next rent period (with service charge, and
  the caution deposit the first time). Shows rent owed, rent to bill and leases ending soon. Renew or end leases.

**Everywhere**
- Long lists (sales, receipts, proformas, customers, vehicles, sources, products, purchases, properties, rentals,
  expenses, the archive, and the lists inside windows) show **25 per page**, with page buttons underneath; choose 10,
  25, 50 or 100 per page (remembered in that browser). A new search or filter goes back to page 1.
- Every **Settings** card, the side panels, and each section of a detail window (vehicle, customer, product,
  property…) has a small **arrow** to fold it away. Settings cards stay folded the next time.

## How it fits together

- **The website** is a React + Vite app (`web/`). It's built into `dist/` and hosted on **Vercel**.
- **The back end** is one **Supabase Edge Function** called `api` (`supabase/functions/api/`, TypeScript). The website
  calls it at `https://vodhnbzxyefbyodhxxeu.supabase.co/functions/v1/api/...` for everything it shows and saves.
- **The database** is the same Supabase project (PostgreSQL), one schema per business:

| Schema | Holds |
|---|---|
| `felsmart_group` | Staff accounts, sign-ins, sign-in log |
| `felsmart`, `sunny`, `agro`, `properties` | Each business's records, documents, numbering and settings |

Row-level security is on with no policies, so Supabase's public data API can't read anything. Only the `api`
function (which connects to the database directly) can.

## What you need

- **Node.js 20 or newer**

## Run it

```bash
cd "/Users/mac/Documents/react /felsmart"   # the folder name "react " ends with a space, so keep the quotes
npm install                                  # first time only
npm run dev
```

Open **http://localhost:5173**. Stop with **Ctrl + C**. The local site talks to the live `api` function and the live
database, so what you change locally is real.

## Signing in and the sample data

- **Sign-in is open for now**: the sign-in page has no email or password fields. Press **Sign in** and you're in as
  the first staff account (Admin). **Anyone who can open the site gets in**, so switch it off before sharing the address:
  in Supabase → Edge Functions → Secrets, add `ERP_OPEN_SIGNIN` = `0`. The email and password form then comes back.
- **Staff sign-in** (once open sign-in is off): `admin@felsmart.com`, password `felsmart2026`. Change that password
  (Settings → your account) and add each person's own account under **Settings → Staff**. The sign-in page only shows
  the sample login while that password still works.
- Each business starts with a few months of sample records. When a business is ready for real use, open its
  **Settings → Sample data → Clear sample data**. That only affects that business; its settings and the staff accounts
  are kept. (Clearing can't be undone.)

Before going live, fill in each business's **company details and bank accounts** in its Settings so they print on its
documents.

## Deploying

**The API** (after changing anything in `supabase/functions/api/`):

```bash
npx supabase login          # first time only: opens the browser to sign in to Supabase
npm run deploy:api
```

**The website** goes on Vercel: import the project (framework **Vite**, build `npm run build`, output `dist`; these
are already in `vercel.json`). Optional environment variable: `VITE_API_URL` (defaults to this Supabase project's
functions address). Once the site has its address, you can limit the API to it: Supabase → Edge Functions → Secrets,
`ERP_ALLOWED_ORIGINS` = `https://your-site.vercel.app`.

**Database changes**: the table definitions are in `supabase/schema/` (already applied). When a table changes, add the
change as a new Supabase migration and update the function code that uses it.

**Speed**: the function runs next to the database (Ireland), so each query takes about a millisecond there. Pages
open in well under a second.

## How documents work

- Numbers run in order per business (`INV-0001`, `RCT-0001`, `PRF-0001`) and are never reused, even after a void.
- Issued documents never change: each keeps its own copy of the customer, prices, company details and bank accounts.
- Each invoice and proforma has a **Show bank account details** switch, and a choice of accounts when there are
  several; it starts with the accounts set for that kind of document in Settings.
- **Print or save as PDF** prints on A4 with the letterhead, amount in words, totals, payment plan (if any) and
  signature lines (invoices and receipts only: a proforma is a quote, so it has none). Felsmart, FEL Agro and FEL Properties print their own logos (from `web/public/brand/`) unless another is uploaded in Settings; FEL Sunny gets the Felsmart bars in its colour until it has one.

## Project structure

```
felsmart/
├── supabase/
│   ├── config.toml            Supabase CLI settings (the api function checks its own sign-in)
│   ├── schema/                the database tables, one SQL file per schema (already applied)
│   └── functions/api/         the back end
│       ├── index.ts           the Edge Function's entry point (settings: ERP_OPEN_SIGNIN, ERP_ALLOWED_ORIGINS)
│       └── lib/
│           ├── api.ts         every API route, sign-in checks, one database transaction per request
│           ├── auth.ts        staff accounts, passwords, sessions
│           ├── sales.ts       sales, invoices, payments, receipts, payment plans, proformas (shared)
│           ├── customers.ts   customers and what each has bought and owes (shared)
│           ├── dashboard.ts   the Dashboard page's figures (shared; each business adds its own part)
│           ├── expenses.ts    company expenses (shared)
│           ├── core.ts        activity log, settings, the archive of issued documents
│           ├── db.ts · util.ts  database access, dates, money and form helpers
│           └── biz/           one file per business: what it sells and its own pages
│               ├── felsmart.ts    vehicles, sources, smart search
│               ├── sunny.ts       products, suppliers, purchases, stock movements
│               ├── agro.ts        fields and ponds, batches, harvests, produce
│               └── properties.ts  estates, units, leases, rent bills
├── web/
│   ├── app/                   the shell: sign-in, side bar, business switcher, and the pages every business shares
│   ├── businesses/            one folder per business: its name, colour, side-bar pages and its own pages
│   │   ├── felsmart/          Vehicles, Sources (Customers is shared, in app/pages)
│   │   ├── sunny/             Products, Purchases
│   │   ├── agro/              Farm, Produce
│   │   └── properties/        Properties, Rentals
│   └── shared/                design tokens (including each business's colour), icons, formatting, the API client
├── vercel.json                how Vercel builds and serves the site
└── archive/                   earlier versions (Ajo Charge, first demo), kept for reference only
```

To add another business later: add a schema for it in Supabase, a module in `supabase/functions/api/lib/biz/`
(registered in `api.ts` and `core.ts`), and a folder in `web/businesses/` (copy the closest existing one).

## Still to do before going live

- **Turn sign-in back on**: Supabase secret `ERP_OPEN_SIGNIN` = `0`.
- **Change the sample admin password** and give each person their own account.
- **Backups**: Supabase takes daily backups on paid plans; on the free plan, export the data regularly.
- **Staff roles**: every account can see every business today. If some staff should only see one business, add roles.
