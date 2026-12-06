# Salon Manager v18.1: Speed Fix

v18.1 makes the app faster. Nothing on the screens works differently, and your data
is not changed. Upgrade the usual way: replace `server.py`, `app-remote.jsx` and
`salon-manager-remote.html`, leave `data/` untouched, restart, then hard refresh
(Ctrl+Shift+R) on every device.

## Why it was slow

With about 1,500 customers and 2,500 bills, two things had become slow:

1. **The Customers screen.** To show each customer's visits, spend and last visit, the
   app went through every bill once for every customer, about 3.7 million checks each
   time the list was drawn, including on every letter typed in the search box.
2. **Loading the app.** Every login and Refresh downloaded about 2.5 MB, uncompressed.
   That's quick on the salon WiFi but slow over Tailscale or mobile data.

## What changed

- **Customers:** visits, spend and last visit for all customers are worked out in one
  pass over the bills. The list shows 100 customers at a time, with **Show more** and
  **Show all** buttons. Search still looks through every customer.
- **Typing in the customer search** no longer freezes while the list redraws.
- **Inactive-customer reminders** (Dashboard and Outreach) use the same one-pass method.
- **The server compresses what it sends.** 2.5 MB becomes about 320 KB.

## Measured on a copy of the salon's data (6 December 2026, phone-speed processor)

| | v18 | v18.1 |
|---|---|---|
| Open Customers | 4.0 s | 0.3 s |
| One letter typed in customer search | up to 0.9 s | 0.1–0.3 s |
| Login to dashboard | 1.3 s | 0.6 s |
| Data downloaded per login / Refresh | 2.5 MB | 0.32 MB |

## Database indexing

Indexing was tested and **not added**. The server reads all of the salon's data from
the database in about 3 milliseconds, and an index saved about 0.3 milliseconds. The
slowness was in the browser and the download, not the database. Indexes may be worth
adding if the data grows about 50 times larger.
