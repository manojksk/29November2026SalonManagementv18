"""v17 release: billing search/gender/notes, customer gender, combo + weekday/weekend
incentives, back-bar stock & purchase orders, date-range P&L with makeup kept separate,
dashboard timeline/refresh."""
import json
import urllib.request

from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff, seed_service, seed_customer, create_simple_bill, pick_service


def api(server, method, path, body=None, token=None):
    req = urllib.request.Request(server.url + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"X-Auth-Token": token} if token else {})})
    with urllib.request.urlopen(req) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def token_for(server, username="manoj", password="pass123456"):
    return api(server, "POST", "/api/login", {"username": username, "password": password})["token"]


async def browser_date(page, offset_days=0, weekday=None):
    """YYYY-MM-DD by the browser's IST clock; weekday=6 gives this week's Saturday, 1 Monday, etc."""
    return await page.evaluate("""([off, wd]) => {
        const d = new Date();
        if (wd !== null) { const cur = d.getDay() === 0 ? 7 : d.getDay(); d.setDate(d.getDate() + (wd - cur)); }
        d.setDate(d.getDate() + off);
        const p = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }""", [offset_days, weekday])


@test
async def test_billing_search_gender_filter_and_notes(page, server):
    await setup_owner(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Meera Female", "9000000001", gender="Female")
    await seed_customer(page, "Raju Male", "9000000002", gender="Male")
    await create_simple_bill(page, "9000000002", "Haircut (₹300)", "Kavya")

    # bill for Meera with a note
    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill("9000000001")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9000000001").first.click()
    row = m.locator(".bg-stone-50.border").first
    await pick_service(row, "Haircut (₹300)")
    await row.locator("select").nth(0).select_option(label="Kavya")
    await m.locator("label:has-text('Notes')").locator("textarea").fill("Sensitive scalp, mild shampoo")
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(500)

    table = page.locator(".sm-tbl")
    text = await table.inner_text()
    assert "Sensitive scalp, mild shampoo" in text, "bill notes should show in the billing list"
    assert "Female" in text and "Male" in text, "gender column should show each customer's gender"

    await page.fill("input[aria-label='Search bills']", "90000 00002")  # phone typed with a space
    await page.wait_for_timeout(200)
    text = await table.inner_text()
    assert "Raju Male" in text and "Meera Female" not in text, "phone search should ignore spaces and match digits"

    await page.fill("input[aria-label='Search bills']", "")
    await page.locator("[aria-label=Gender] button:text-is('Female')").click()
    await page.wait_for_timeout(200)
    text = await table.inner_text()
    assert "Meera Female" in text and "Raju Male" not in text, "Female filter should hide male customers' bills"


@test
async def test_customer_list_shows_and_filters_gender(page, server):
    await login(page, server)
    await goto_tab(page, "Customers")
    text = await page.inner_text("#root")
    assert "GENDER" in text.upper()
    await page.locator("[aria-label=Gender] button:text-is('Male')").click()
    await page.wait_for_timeout(200)
    text = await page.inner_text("table")
    assert "Raju Male" in text and "Meera Female" not in text


@test
async def test_combo_incentive_paid_only_when_target_missed(page, server):
    await login(page, server)
    tok = token_for(server)
    today = await browser_date(page)
    staff = {"id": "st-combo", "name": "Comboist", "weekdayTarget": 5000, "weekendTarget": 5000, "dailyTarget": 5000, "incentivePercent": 5, "monthlyTarget": 0}
    api(server, "POST", "/api/staff", staff, tok)
    api(server, "POST", "/api/services", {"id": "sv-combo", "name": "Facial + Cleanup combo", "category": "Combo", "price": 1800, "comboIncentive": 100}, tok)
    api(server, "POST", "/api/bills", {"id": "b-combo", "date": today + "T00:00:00.000Z", "customerId": "", "staffId": "st-combo",
                                       "items": [{"serviceId": "sv-combo", "price": 1800, "staffId": "st-combo"}], "subtotal": 1800,
                                       "discountPercent": 0, "discountAmount": 0, "total": 1800, "payments": [{"mode": "Cash", "amount": 1800}]}, tok)
    await page.reload()
    await login(page, server)
    await goto_tab(page, "OT & Incentives")
    await page.locator("label:has-text('Staff')").first.locator("select").select_option(label="Comboist")
    await page.wait_for_timeout(300)
    combo_amt = await page.locator("[data-testid=combo-incentive]").inner_text()
    assert combo_amt.strip() == "₹100", f"target 5000 missed (net 1,715) so the ₹100 combo incentive is paid, got {combo_amt}"
    text = await page.inner_text("#root")
    idx = text.lower().find("incentive earned")
    assert "₹0" in text[idx:idx + 30], "no % incentive when the target is missed"

    staff.update({"weekdayTarget": 1000, "weekendTarget": 1000, "dailyTarget": 1000})
    api(server, "PUT", "/api/staff/st-combo", staff, tok)
    await page.reload()
    await login(page, server)
    await goto_tab(page, "OT & Incentives")
    await page.locator("label:has-text('Staff')").first.locator("select").select_option(label="Comboist")
    await page.wait_for_timeout(300)
    combo_amt = await page.locator("[data-testid=combo-incentive]").inner_text()
    assert combo_amt.strip() == "₹0", "target met -> combo incentive not paid (normal % applies instead)"
    text = await page.inner_text("#root")
    idx = text.lower().find("incentive earned")
    assert "₹86" in text[idx:idx + 30], "5% of net 1,715 = ₹86 when the target is met"


@test
async def test_weekday_and_weekend_targets_picked_by_date(page, server):
    await login(page, server)
    tok = token_for(server)
    api(server, "POST", "/api/staff", {"id": "st-wk", "name": "Weekender", "weekdayTarget": 3000, "weekendTarget": 9000, "dailyTarget": 3000, "incentivePercent": 5}, tok)
    await page.reload()
    await login(page, server)
    await goto_tab(page, "OT & Incentives")
    await page.locator("label:has-text('Staff')").first.locator("select").select_option(label="Weekender")
    saturday = await browser_date(page, weekday=6)
    wednesday = await browser_date(page, weekday=3)
    date_input = page.locator("label:has-text('Date')").first.locator("input")
    await date_input.fill(saturday)
    await page.wait_for_timeout(200)
    assert "Weekend target: ₹9,000" in await page.inner_text("#root")
    await date_input.fill(wednesday)
    await page.wait_for_timeout(200)
    assert "Weekday target: ₹3,000" in await page.inner_text("#root")


@test
async def test_backbar_stock_usage_count_and_purchase_order(page, server):
    await login(page, server)
    # 1. add a consumable with opening stock
    await goto_tab(page, "Stock & Orders")
    await page.click("button:has-text('+ Add Product')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Product Name')").locator("input").fill("Hair Spa Cream")
    await m.locator("label:has-text('Pack Size')").locator("input").fill("500")
    await m.locator("label:has-text('Reorder Level')").locator("input").fill("500")
    await m.locator("label:has-text('Cost per Pack')").locator("input").fill("700")
    await m.locator("label:has-text('In Stock Today')").locator("input").fill("900")
    await m.locator("label:has-text('Vendor')").first.locator("input").fill("Sri Murugan Agencies")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(500)
    t = await page.inner_text(".sm-tbl")
    assert "900 g" in t, "new product should show its opening stock: " + t[:300]

    # 2. a service that usually uses 40 g
    await goto_tab(page, "Services")
    await page.click("button:has-text('+ New Service')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Hair Spa")
    await m.locator("input").nth(1).fill("900")
    await m.locator("button:has-text('+ Add product')").click()
    await m.locator("select[aria-label='Usual product']").select_option(label="Hair Spa Cream")
    await m.locator("input[aria-label='Usual quantity']").fill("40")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)

    # 3. bill pre-fills 40 g; staff changes it to 45 g
    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill("9000000001")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9000000001").first.click()
    row = m.locator(".bg-stone-50.border").first
    await pick_service(row, "Hair Spa (₹900)")
    await row.locator("select").nth(0).select_option(label="Kavya")
    qty = m.locator("input[aria-label='Quantity used']")
    assert await qty.input_value() == "40", "usage should pre-fill from the service's usual amount"
    await qty.fill("45")
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(500)

    await goto_tab(page, "Stock & Orders")
    t = await page.inner_text(".sm-tbl")
    assert "855 g" in t, "900 g - 45 g used on the bill = 855 g: " + t[:300]

    # 4. wastage adjustment
    await page.click("button:has-text('Record wastage / adjustment')")
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Quantity')").locator("input").fill("5")
    await m.locator("button:has-text('Save Adjustment')").click()
    await page.wait_for_timeout(400)
    t = await page.inner_text(".sm-tbl")
    assert "850 g" in t, "5 g wastage should leave 850 g: " + t[:300]

    # 5. stock count: actual 800 g
    await page.locator("[aria-label='Stock sections'] button:has-text('Stock count')").click()
    await page.fill("input[aria-label='Actual Hair Spa Cream']", "800")
    await page.click("button:has-text('Save Count')")
    await page.wait_for_timeout(400)
    await page.locator("[aria-label='Stock sections'] button:has-text('Stock levels')").click()
    await page.wait_for_timeout(300)
    text = await page.inner_text(".sm-tbl")
    if "800 g" not in text:
        await page.screenshot(path="/tmp/claude-0/-home-claude/674e9874-ef49-5b94-9006-94a4ad382946/scratchpad/stockfail.png", full_page=True)
    assert "800 g" in text, "stock count should set stock to the counted 800 g: " + text[:400]

    # 6. below reorder level after another 350 g wastage -> suggest, create PO, receive 2 packs
    await page.click("button:has-text('Record wastage / adjustment')")
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Quantity')").locator("input").fill("350")
    await m.locator("button:has-text('Save Adjustment')").click()
    await page.wait_for_timeout(400)
    await page.locator("[aria-label='Stock sections'] button:has-text('Reorder')").click()
    await page.wait_for_timeout(200)
    assert "Sri Murugan Agencies" in await page.inner_text("#root"), "reorder suggestion should group by vendor"
    await page.fill("input[aria-label='Order quantity for Hair Spa Cream']", "2")
    await page.click("button:has-text('Create purchase order')")
    await page.wait_for_timeout(500)
    assert "PO-0001" in await page.inner_text("#root"), "server should number the first purchase order PO-0001"
    await page.click("button:has-text('Receive')")
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Vendor Invoice No.')").locator("input").fill("SMA/0442")
    await m.locator("button:has-text('Mark Received')").click()
    await page.wait_for_timeout(500)
    text = await page.inner_text("#root")
    assert "Received" in text and "SMA/0442" in text, "PO should be marked received with the invoice number"
    await page.locator("[aria-label='Stock sections'] button:has-text('Stock levels')").click()
    assert "1,450 g" in await page.inner_text(".sm-tbl"), "450 g + 2 packs x 500 g = 1,450 g"


@test
async def test_pnl_date_range_excludes_makeup_and_links_to_booking(page, server):
    await login(page, server)
    tok = token_for(server)
    today = await browser_date(page)
    api(server, "POST", "/api/makeup-bookings", {"id": "mk-pnl", "type": "Bride", "stage": "Confirmed", "clientName": "PnL Bride", "price": 50000,
                                                 "payments": [{"id": "p1", "date": today, "type": "Advance", "amount": 20000, "mode": "UPI", "collectedBy": "Kavya", "notes": ""}]}, tok)
    # an older-style bill carrying a makeup advance: salon sales must ignore the advance
    api(server, "POST", "/api/bills", {"id": "b-old-mk", "date": today + "T00:00:00.000Z", "customerId": "", "staffId": "",
                                       "items": [{"serviceId": "", "price": 1000, "staffId": ""}], "subtotal": 1000, "discountPercent": 0,
                                       "discountAmount": 0, "total": 1000, "makeupAdvance": 5000, "payments": [{"mode": "Cash", "amount": 6000}]}, tok)
    await page.click("button:has-text('Log out')")
    await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "admin")
    await page.fill("input >> nth=1", "admin")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(600)
    await goto_tab(page, "Admin — P&L")
    await page.wait_for_timeout(600)
    rng = await page.locator("[data-testid=pnl-range]").inner_text()
    assert "Showing" in rng
    mk = await page.locator("[data-testid=pnl-makeup]").inner_text()
    assert "MK-" in mk and "PnL Bride" in mk and "20,000" in mk, "makeup payments in range should be listed separately with the booking ID"
    net = await page.locator("[data-testid=pnl-total-net]").inner_text()
    assert "20,000" not in net and "25,000" not in net, "makeup money must not be in salon net sales"

    # custom range that excludes today -> no makeup payments listed
    await page.locator("[aria-label=Period] button:has-text('Custom')").click()
    await page.locator("label:has-text('From')").locator("input").fill("2020-01-01")
    await page.locator("label:has-text('To')").locator("input").fill("2020-01-31")
    await page.wait_for_timeout(600)
    assert "No makeup payments in this period" in await page.locator("[data-testid=pnl-makeup]").inner_text()

    # link opens the booking
    await page.locator("[aria-label=Period] button:has-text('Current cycle')").click()
    await page.wait_for_timeout(600)
    await page.locator("[data-testid=pnl-makeup] button.sm-link").first.click()
    await page.wait_for_timeout(500)
    assert "PnL Bride" in await page.locator(".fixed.inset-0").inner_text(), "booking ID link should open that makeup booking"


@test
async def test_dashboard_timeline_refresh_and_salon_only_sales(page, server):
    await login(page, server)
    tok = token_for(server)
    await goto_tab(page, "Dashboard")
    gross_before = await page.locator("[data-testid=kpi-gross]").inner_text()
    # a bill created elsewhere (another device) appears after Refresh
    today = await browser_date(page)
    api(server, "POST", "/api/bills", {"id": "b-refresh", "date": today + "T00:00:00.000Z", "customerId": "", "staffId": "",
                                       "items": [{"serviceId": "", "price": 7777, "staffId": ""}], "subtotal": 7777, "discountPercent": 0,
                                       "discountAmount": 0, "total": 7777, "payments": [{"mode": "Cash", "amount": 7777}]}, tok)
    assert await page.locator("[data-testid=kpi-gross]").inner_text() == gross_before
    await page.click("button:has-text('Refresh')")
    await page.wait_for_timeout(800)
    gross_after = await page.locator("[data-testid=kpi-gross]").inner_text()
    assert gross_after != gross_before, "Refresh should pull the new bill from the server"

    # Today only: the 7,777 bill, the 1,000 service from the older makeup-advance bill (its ₹5,000 advance excluded), plus earlier test bills
    await page.locator("[aria-label=Timeline] button:has-text('Today')").click()
    await page.wait_for_timeout(300)
    today_text = await page.locator("[data-testid=kpi-gross]").inner_text()
    # today's bills in this module: 2 haircuts (600) + combo (1,800) + hair spa (900) + older bill's service (1,000) + refresh bill (7,777)
    # = 12,077. The older bill's ₹5,000 makeup advance must NOT be counted (would give 17,077).
    assert today_text == "₹12,077", f"salon-only gross for today should be ₹12,077, got {today_text}"
    # custom range with no bills
    await page.locator("[aria-label=Timeline] button:has-text('Custom')").click()
    await page.locator("label:has-text('From')").locator("input").fill("2020-01-01")
    await page.locator("label:has-text('To')").locator("input").fill("2020-01-07")
    await page.wait_for_timeout(300)
    assert (await page.locator("[data-testid=kpi-gross]").inner_text()) == "₹0"
    assert "No bills in this range" in await page.inner_text("#root")
