# Salon Manager — Regression Test Suite

An automated end-to-end test suite for the Salon Manager app, using
Playwright to drive a real browser against a real, freshly-started copy
of `server.py` for every test file.

## Setup (one-time)

```bash
pip install playwright
playwright install chromium
```

## Running the tests

```bash
python3 run_tests.py                 # run everything (61 tests, ~12 minutes)
python3 run_tests.py billing          # only tests whose file or function name contains "billing"
python3 run_tests.py concurrent       # e.g. just the race-condition stress tests, across all files
```

Each run prints PASS/FAIL per test and a summary at the end. Exit code is
0 if everything passed, 1 if anything failed — safe to wire into a CI
pipeline or a pre-release checklist.

## How this is built, and why

This uses **raw Playwright** (`playwright.sync`/`async_api`) with a small
custom runner (`tests/framework.py`), **not** `pytest` + `pytest-playwright`.

The reason is practical, not a preference: the environment this suite was
built in has no internet access, so I couldn't install
`pytest-playwright` to verify the suite actually runs correctly before
handing it to you. Every test in this suite has been run, and passes,
against the real app — I wasn't willing to hand over pytest-syntax tests
I had no way to execute myself first.

If you'd rather use real pytest (recommended if you're comfortable with
it — you get `pytest -k`, HTML reports, parallel runs via
`pytest-xdist`, IDE integration, etc.), the migration is small. See
"Migrating to pytest-playwright" below.

## What each test file covers

| File | Covers |
|---|---|
| `test_auth.py` | Login/setup, wrong password, seeded admin account, Admin/P&L role gating, Team Access shared data |
| `test_customers.py` | CRUD, duplicate-phone prevention, a 15-way concurrent duplicate-phone race |
| `test_staff_services.py` | Staff CRUD incl. Daily Target/Incentive %, Services CRUD incl. Premium category |
| `test_billing.py` | Bill creation/edit/delete, invoice numbering, **the couple-on-one-bill per-service staff split**, retail product sale → automatic stock deduction, a 20-way concurrent invoice-number race |
| `test_enquiries_appointments.py` | Enquiry CRUD incl. the Follow-up Time field, status filtering, Appointment CRUD incl. the WhatsApp "Same" button |
| `test_attendance_roster.py` | Per-date independence (the exact bug found and fixed earlier), unsaved-changes warning, Shift Roster day/date alignment (**the timezone regression test**), Auto-Assign |
| `test_makeup_inventory.py` | Makeup Booking CRUD incl. balance auto-calc and type filtering, Stock Entry add/edit, Manage Products "Mark as Over", a 20-way concurrent stock-invoice-number race |
| `test_expenses_payroll.py` | Expense CRUD, **OT formula verification** (₹50/hr prorated, 30-min minimum), **Incentive formula verification** (% of real net sales, only if target met), saving to payroll history |
| `test_dashboard.py` | **The exact reported timezone bug** (appointment landing on the wrong day-card), real-data revenue/service-mix, both reminder cards (Appointments due within 2hrs, Follow-Ups due/overdue) |
| `test_reports_admin.py` | Total Sales GST math, Bill Summary multi-staff display, Service Provider report, **Admin P&L margin-only calculation**, Backup |

**56 tests total** (v17), all passing as of this suite's delivery. `test_v17_features.py` covers the v17 changes.

## What's NOT covered yet

Being upfront about the real gaps, not just the successes:

- **Memberships** — plan creation and discount auto-apply have no dedicated test file yet.
- **Outreach** — inactive-customer/birthday detection logic isn't tested here.
- **AI Assistant** — can't be tested end-to-end without a real Anthropic API key; only the "not configured" UI state would be safe to test without one.
- **Service Performance report tab** and **Customer Report tab** — the other two Reports tabs beyond what's covered above.
- **File uploads/exports** — CSV download *content* isn't verified in most places (several were checked manually during development, but aren't asserted on here).
- Every test runs against a **fresh, empty database** per file. There's no test yet for how the app behaves with a large, realistic dataset (hundreds of customers/bills) — performance and pagination aren't covered.

If any of these matter to you, they're straightforward to add following the same pattern as the existing files.

## A note on test isolation

Tests within the same file share one running server (and therefore one
database) — this is deliberate, so later tests in a file can build on
earlier ones' seeded data (a customer, a staff member) rather than
re-creating everything from scratch every time. This means:

- The **first** test in each file calls `setup_owner()` (creates the account).
- Every other test in that file calls `login()` instead (the account already exists).
- Entities seeded in one test (a phone number, a product name) should be
  given distinct values from entities seeded in other tests in the same
  file, to avoid accidental collisions (e.g. a "duplicate phone" test
  colliding with a genuinely-different customer from an earlier test).

Different test **files** always get their own separate server and database.

## Migrating to pytest-playwright (optional)

If you install `pytest` and `pytest-playwright` on your own machine, here's
what changes — it's mechanical, not a rewrite:

```bash
pip install pytest pytest-playwright
playwright install chromium
```

Replace `tests/framework.py`'s server-lifecycle logic with a `conftest.py`
fixture:

```python
# tests/conftest.py
import pytest
from framework import LiveServer  # the LiveServer class can stay as-is

@pytest.fixture(scope="module")
def server(request):
    srv = LiveServer(request.module.__name__)
    srv.start()
    yield srv
    srv.stop()
```

Then each test file only needs two small changes:
1. Remove `from framework import test` and the `@test` decorator on every function.
2. Add `def test_foo(page, server):` — pytest-playwright already provides
   the `page` fixture; `server` now comes from the `conftest.py` fixture above.

Everything else — the test bodies, `helpers.py`, all the assertions — stays
exactly the same, since they were written in plain `assert` style from the
start specifically to make this migration painless.
