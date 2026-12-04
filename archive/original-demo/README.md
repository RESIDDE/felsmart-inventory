# Ajo Charge

Crew esusu charging and Crew Tab credit for the Felsmart EV charging station, with a driver app and an admin dashboard.

## Run it

You only need Python 3.9 or newer. There is nothing else to install.

1. Unzip the folder.
2. Open a terminal in the folder. On Windows, open the folder, type `cmd` in the address bar and press Enter.
3. Run:

   ```
   python3 app.py
   ```

   On Windows, use `python app.py` or `py app.py`.

4. Open http://localhost:8000 in your browser.
   - Driver app: http://localhost:8000/driver.html
   - Admin dashboard: http://localhost:8000/admin.html

The first run creates `ajo_charge.db` and fills it with sample crews, drivers and about three weeks of charging history. To start again from fresh sample data, use **Reset demo data** in the admin dashboard, or run `python3 app.py --reset`.

### Opening the driver app on your phone

Start the server with `python3 app.py --host 0.0.0.0`. Make sure your phone is on the same Wi-Fi, then open `http://<your computer's IP>:8000/driver.html` on the phone.

## How the rules work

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
| A tab not repaid by midnight becomes overdue and Crew Tab pauses for 30 days. The admin can then take it from the crew pot (1 free charge) or mark it paid late. A second miss closes Crew Tab for good. | `suspension_days`, `max_defaults` |
| Price per charge (sample figure) | `price_per_charge` = 8500 |

Charges on Crew Tab count as paid charges for the pot and the weekly target. Free charges and walk-in customers don't.

To change any of these numbers, edit `DEFAULT_SETTINGS` near the top of `app.py`, then run `python3 app.py --reset`.

## Files

```
app.py          server, database and all the rules
static/
  index.html    start page
  driver.html   driver app (phone layout)
  driver.js
  admin.html    admin dashboard
  admin.js
  common.js     shared helpers
  style.css
```

## Before using it with real drivers

This is a working demo, not a finished product. It still needs:

- **Logins.** Anyone can pick any driver from the "Demo login" menu, and the admin page has no password. Drivers need phone and OTP sign-in, and staff need their own accounts.
- **Real payments.** The Repay button only marks a tab as paid. It should connect to Paystack, Flutterwave or bank transfer confirmation, so a tab is only cleared once the money arrives.
- **Charger connection.** Staff start and end charges by hand. Most DC chargers speak OCPP, which would let charges start, stop and get recorded automatically.
- **Hosting and backups.** It runs on one computer with a single SQLite file. A live service needs a proper server, HTTPS and daily backups.
