# Salon Manager v18: What's New

v18 adds three things you asked for. The upgrade is the usual one: replace
`server.py`, `app-remote.jsx` and `salon-manager-remote.html`, leave `data/`
untouched, restart, then hard refresh (Ctrl+Shift+R) on every device.
There is no one-time setup this time.

## 1. New customers list

- **Customers** now has three tabs: *All customers*, *New customers* and *Not returned*.
- On the Dashboard, the **New This Month** card and the **New clients** box both open
  the *New customers* tab with matching dates.
- A **new customer** is someone whose **first-ever bill** falls between From and To.
- Pick *This cycle*, *Previous cycle*, *Last 30 days* or any From / To dates, and filter
  by gender.
- Columns: name, phone, gender, first visit, first bill amount, services, staff,
  visits so far and whether they came back.
- **Export CSV** downloads the list. It opens in Excel and Google Sheets, and includes
  the invoice number and customer notes.

## 2. New clients not back in 25+ days

- New Dashboard card: **New clients not back in 25+ days**. Click it to open the list.
- The list shows customers who **came only once** and haven't been back for 25 days or
  more. You can change this to 30, 45, 60 or 90 days, and choose the first-visit dates.
- Click a customer to open the follow-up panel. It has WhatsApp and Call buttons, a
  **status** (Called, No answer, WhatsApp sent, Will visit, Booked appointment, Not
  interested), a **comment** box and an optional call-back date.
- Every follow-up is kept with the date, time and who wrote it, newest first.
- Filter the list by *Not contacted*, *In progress* or *Closed* (Booked or Not interested).
- **Export CSV** includes the latest follow-up status, comment, who wrote it and when.
- A customer leaves the list automatically when they come back for a second bill.

## 3. Service search on bills

- The service dropdown on a bill is now a **search box**. Type part of the name
  ("fac", "hair spa", "kera"). Words can be in any order.
- Results are grouped as Combo, Premium and Regular.
- With the box empty, your **most-billed services** show first.
- Use the arrow keys and Enter, or click. The price and usual products fill in as before.

## Things that now count differently

- **"New This Month" and "New clients" on the Dashboard now count first bills**, not the
  date the customer record was added. A customer added without a bill isn't counted
  until their first bill. Someone who visited long ago and was added to the system
  recently isn't counted as new. The number may differ a little from v17.
- The *not returned* card only counts first visits from the **last 90 days**, so it
  doesn't fill up with one-time customers from years ago. Customers whose latest
  follow-up is **Not interested** are left out of the card's count. They stay on the list.
