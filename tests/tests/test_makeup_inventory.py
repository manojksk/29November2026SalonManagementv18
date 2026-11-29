import asyncio
import urllib.request
import json

from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff


async def _new_booking(page, name, type_="Bride", price=None, event_date="2027-01-14"):
    await goto_tab(page, "Makeup Bookings")
    await page.click("button:has-text('+ New Booking')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator(f"button:has-text('{type_}')").first.click()
    await m.locator("label:has-text('Client Name')").locator("input").fill(name)
    await m.locator("label:has-text('Event Date')").locator("input").fill(event_date)
    if price is not None:
        await m.locator("label:has-text('Price of Package')").locator("input").fill(str(price))
    return m


async def _record_payment(page, m, amount, collected_by, mode="UPI", notes=""):
    await m.locator("button:has-text('+ Record payment')").click()
    await page.wait_for_timeout(150)
    f = m.locator("[data-testid=payment-form]")
    await f.locator("label:has-text('Amount')").locator("input").fill(str(amount))
    await f.locator("label:has-text('Mode')").locator("select").select_option(label=mode)
    await f.locator("label:has-text('Collected By')").locator("select").select_option(label=collected_by)
    if notes:
        await f.locator("label:has-text('Payment Notes')").locator("textarea").fill(notes)
    await f.locator("button:has-text('Save Payment')").click()
    await page.wait_for_timeout(300)


@test
async def test_makeup_booking_crud_and_balance_calc(page, server):
    await setup_owner(page, server)
    await seed_staff(page, "Kavya")
    m = await _new_booking(page, "Deepa R", price=25000)
    await m.locator("label:has-text('Makeup Artist')").locator("select").select_option(label="Kavya")
    await _record_payment(page, m, 10000, "Kavya", notes="GPay to salon number")
    text = await m.inner_text()
    assert "15,000 due" in text, "balance should auto-calculate as price minus payments (25000-10000=15000)"
    assert "GPay to salon number" in text and "Kavya" in text, "payment row should show notes and who collected it"
    await m.locator("button:has-text('Save')").last.click()
    await page.wait_for_timeout(400)
    col = await page.locator("[data-testid='stage-Confirmed']").inner_text()
    assert "Deepa R" in col, "recording the advance should move the booking to Confirmed"
    assert "MK-0001" in col, "the server should assign booking ID MK-0001"
    assert "15,000" in col


@test
async def test_makeup_booking_type_filter(page, server):
    await login(page, server)
    m = await _new_booking(page, "Arjun K", type_="Groom")
    await m.locator("button:has-text('Save')").last.click()
    await page.wait_for_timeout(400)
    await page.locator("[aria-label=Type] button:has-text('Bride')").click()
    await page.wait_for_timeout(200)
    text = await page.inner_text("[data-testid=makeup-pipeline]")
    assert "Arjun K" not in text, "Bride filter should hide the Groom booking"
    assert "Deepa R" in text
    await page.locator("[aria-label=Type] button:has-text('All')").click()


@test
async def test_makeup_stage_rules_and_close_with_review(page, server):
    """Can't confirm without an advance, can't mark the balance collected or close
    while money is due, and can't close without a rating."""
    await login(page, server)
    m = await _new_booking(page, "Stage Test", type_="Party", price=6000)
    adv = m.locator("[data-testid=advance-stage]")
    assert await adv.is_disabled(), "moving to Confirmed must need an advance first"
    assert "Record the advance" in await m.inner_text()
    await _record_payment(page, m, 2000, "Kavya", mode="Cash")
    await m.locator("button:has-text('Save')").last.click()
    await page.wait_for_timeout(400)

    await page.locator("[data-testid='stage-Confirmed']").locator("button:has-text('Stage Test')").click()
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    await m.locator("[data-testid=advance-stage]").click()   # -> Trial done
    await page.wait_for_timeout(300)
    await m.locator("[data-testid=advance-stage]").click()   # -> Event done
    await page.wait_for_timeout(300)
    assert await m.locator("[data-testid=advance-stage]").is_disabled(), "Balance collected must need the balance at 0"
    assert "Collect the balance of ₹4,000" in await m.inner_text()
    await _record_payment(page, m, 4000, "Kavya", mode="Cash", notes="Collected at the venue, handed to owner")
    assert "Fully paid" in await m.inner_text()
    # paying in full at "Event done" moves it to "Balance collected" automatically
    assert await m.locator("[data-testid=advance-stage]").is_disabled(), "closing must need a rating"
    assert "rating" in (await m.inner_text()).lower()
    await m.locator("[aria-label='5 stars']").click()
    await m.locator("label:has-text('Client Review')").locator("textarea").fill("Lovely work")
    await m.locator("[data-testid=advance-stage]").click()   # -> Closed
    await page.wait_for_timeout(300)
    await m.locator("button:has-text('Save')").last.click()
    await page.wait_for_timeout(400)
    closed = await page.locator("[data-testid='stage-Closed']").inner_text()
    assert "Stage Test" in closed, "booking should be in the Closed column"
    assert "★★★★★" in closed


@test
async def test_makeup_booking_delete(page, server):
    await login(page, server)
    m = await _new_booking(page, "DeleteBooking")
    await m.locator("button:has-text('Save')").last.click()
    await page.wait_for_timeout(400)
    await page.click("text=DeleteBooking")
    await page.wait_for_timeout(300)
    await page.locator(".fixed.inset-0").locator("button:has-text('Delete')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "DeleteBooking" not in text


@test
async def test_stock_entry_add_edit_appears_in_current_stock(page, server):
    await login(page, server)
    await goto_tab(page, "Product Inventory")
    await page.locator("label:has-text('Vendor Name')").locator("input").fill("Beauty Mart")
    await page.locator("label:has-text('Product')").first.locator("input").fill("Argan Serum")
    await page.locator("label:has-text('Quantity')").locator("input").fill("20")
    await page.locator("label:has-text('Landing Price')").locator("input").fill("400")
    await page.locator("label:has-text('Sale Price')").locator("input").fill("650")
    await page.click("button:has-text('Save Stock Entry')")
    await page.wait_for_timeout(500)
    text = await page.inner_text("#root")
    assert "Argan Serum" in text and "20" in text

    await page.click("text=Argan Serum")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Quantity Available')").locator("input").fill("25")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "25" in text, "editing stock quantity should persist"


@test
async def test_manage_products_mark_as_over(page, server):
    await login(page, server)
    await goto_tab(page, "Product Inventory")
    await page.locator("label:has-text('Vendor Name')").locator("input").fill("Vendor2")
    await page.locator("label:has-text('Product')").first.locator("input").fill("Test Cream")
    await page.locator("label:has-text('Quantity')").locator("input").fill("10")
    await page.click("button:has-text('Save Stock Entry')")
    await page.wait_for_timeout(500)

    await goto_tab(page, "Manage Products")
    row_count_before = await page.locator("table tbody tr").count()
    row = page.locator("tr", has_text="Test Cream")
    await row.locator("button:has-text('Mark as Over')").click()
    await page.wait_for_timeout(500)
    row_count_after = await page.locator("table tbody tr").count()
    assert row_count_after == row_count_before - 1, "Mark as Over should remove exactly one product"

    await goto_tab(page, "Product Inventory")
    await page.click("button:has-text('Current Stock')")
    await page.wait_for_timeout(700)
    table_text = await page.locator("table").inner_text() if await page.locator("table").count() else ""
    assert "Test Cream" not in table_text, f"marked-over product should disappear from Current Stock too -- table was: {table_text!r}"


@test
async def test_concurrent_stock_entries_never_collide_on_invoice_number(page, server):
    await login(page, server)

    def req(method, path, body=None, token=None):
        url = server.url + path
        data = json.dumps(body).encode() if body is not None else None
        r = urllib.request.Request(url, data=data, method=method)
        r.add_header("Content-Type", "application/json")
        if token:
            r.add_header("X-Auth-Token", token)
        try:
            with urllib.request.urlopen(r) as resp:
                return resp.status, json.loads(resp.read().decode())
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read().decode())

    status, out = req("POST", "/api/login", {"username": "manoj", "password": "pass123456"})
    token = out["token"]

    results = []

    async def create_one(i):
        loop = asyncio.get_event_loop()
        status, out = await loop.run_in_executor(
            None, req, "POST", "/api/stock-entries",
            {"vendorName": f"Vendor{i}", "purchaseDate": "2026-08-26",
             "products": [{"id": f"p{i}", "product": "Item", "quantity": 5, "landingPrice": 10, "salePrice": 20, "type": "Retail"}]},
            token,
        )
        results.append(out.get("invoiceNumber"))

    await asyncio.gather(*(create_one(i) for i in range(20)))
    assert len(set(results)) == 20, f"expected 20 unique stock invoice numbers, got duplicates: {sorted(results)}"
