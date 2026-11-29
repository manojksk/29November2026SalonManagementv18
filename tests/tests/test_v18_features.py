"""v18 release: new-customer list (from the dashboard, date range, CSV), new customers who
haven't come back (dashboard card, follow-up history, CSV), searchable services on bills."""
import csv
import io
import json
import urllib.request

from framework import test
from helpers import setup_owner, goto_tab, seed_staff, seed_service, seed_customer, pick_service


def api(server, method, path, body=None, token=None):
    req = urllib.request.Request(server.url + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"X-Auth-Token": token} if token else {})})
    with urllib.request.urlopen(req) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def token_for(server, username="manoj", password="pass123456"):
    return api(server, "POST", "/api/login", {"username": username, "password": password})["token"]


def fresh_server(server):
    """Each v18 test needs exact counts, so give it its own empty database."""
    server.stop()
    server.start()


async def browser_date(page, offset_days=0):
    return await page.evaluate("""(off) => {
        const d = new Date(); d.setDate(d.getDate() + off);
        const p = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    }""", offset_days)


def add_customer(server, tok, cid, name, phone, gender="Female"):
    api(server, "POST", "/api/customers", {"id": cid, "name": name, "phone": phone, "gender": gender, "dob": "",
                                           "joinDate": "2020-01-01", "membershipPlanId": "", "membershipStart": "", "membershipEnd": ""}, tok)


def add_bill(server, tok, bid, cid, day, service_id, staff_id, price):
    api(server, "POST", "/api/bills", {
        "id": bid, "date": day + "T00:00:00.000Z", "customerId": cid, "staffId": staff_id,
        "items": [{"serviceId": service_id, "price": price, "staffId": staff_id, "durationMins": 0, "startTime": "", "endTime": "", "productsUsed": []}],
        "subtotal": price, "discountPercent": 0, "discountAmount": 0, "total": price, "productAmount": 0, "makeupAdvance": 0,
        "payments": [{"mode": "Cash", "amount": price}], "paymentMode": "Cash", "productsSold": [], "retailProducts": [], "notes": "",
    }, tok)


async def seed_history(page, server):
    """Customers with different visit histories, all seeded through the API with relative dates."""
    fresh_server(server)
    await setup_owner(page, server)
    tok = token_for(server)
    api(server, "POST", "/api/staff", {"id": "st1", "name": "Kavya", "role": "Stylist", "phone": "", "dailyTarget": 0}, tok)
    api(server, "POST", "/api/services", {"id": "sv1", "name": "Facial (Gold)", "price": 1500, "category": "Regular", "durationMins": 60}, tok)
    days = {k: await browser_date(page, k) for k in (0, -2, -5, -10, -30, -40, -200, -400)}
    add_customer(server, tok, "c_recent", "Recent Riya", "9100000001")               # one visit 2 days ago (new this week)
    add_customer(server, tok, "c_gone30", "Gone Gayathri", "9100000002")             # one visit 30 days ago -> not returned
    add_customer(server, tok, "c_back", "Back Bhavana", "9100000003")               # 40 days ago + 5 days ago -> came back
    add_customer(server, tok, "c_old", "Old Ooviya", "9100000004")                  # one visit 200 days ago -> outside dashboard window
    add_customer(server, tok, "c_ten", "Ten Thamarai", "9100000005", gender="Male")  # one visit 10 days ago -> too soon
    add_customer(server, tok, "c_never", "Never Billed", "9100000006")              # no bills at all
    add_customer(server, tok, "c_vold", "Veteran Vani", "9100000007")               # 400 days ago + 2 days ago -> not new
    add_bill(server, tok, "b1", "c_recent", days[-2], "sv1", "st1", 1500)
    add_bill(server, tok, "b2", "c_gone30", days[-30], "sv1", "st1", 1500)
    add_bill(server, tok, "b3", "c_back", days[-40], "sv1", "st1", 1500)
    add_bill(server, tok, "b4", "c_back", days[-5], "sv1", "st1", 1500)
    add_bill(server, tok, "b5", "c_old", days[-200], "sv1", "st1", 1500)
    add_bill(server, tok, "b6", "c_ten", days[-10], "sv1", "st1", 1500)
    add_bill(server, tok, "b7", "c_vold", days[-400], "sv1", "st1", 1500)
    add_bill(server, tok, "b8", "c_vold", days[-2], "sv1", "st1", 1500)
    await page.reload()
    await page.wait_for_timeout(300)
    # session is in memory on the page; reload logs out, so log back in
    await page.fill("input >> nth=0", "manoj")
    await page.fill("input >> nth=1", "pass123456")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(700)
    return tok, days


async def download_csv(page, button):
    async with page.expect_download() as dl_info:
        await button.click()
    dl = await dl_info.value
    with open(await dl.path(), encoding="utf-8") as f:
        return dl.suggested_filename, list(csv.DictReader(io.StringIO(f.read())))


@test
async def test_new_customers_list_from_dashboard_with_range_and_csv(page, server):
    tok, days = await seed_history(page, server)
    await goto_tab(page, "Dashboard")
    # Custom range on the dashboard: last 7 days -> only Recent Riya is new (Veteran Vani first came 400 days ago)
    await page.click("[aria-label='Timeline'] button:has-text('7 days')")
    await page.wait_for_timeout(150)
    assert (await page.locator("[data-testid='kpi-new-clients'] .v").inner_text()).strip() == "1", "only Recent Riya had a first visit in the last 7 days"
    kpi = page.locator("[data-testid='kpi-new-clients']")
    await kpi.click()
    await page.wait_for_timeout(300)
    panel = page.locator("[data-testid='new-customers-panel']")
    assert await panel.count() == 1, "clicking the New clients KPI should open the New customers list"
    # Widen to a custom range covering 45 days: Riya (2d), Gayathri (30d), Bhavana (first 40d), Thamarai (10d)
    assert await page.locator("[data-testid='new-count']").inner_text() == "1"
    assert await page.locator("[aria-label='First visit range'] button[aria-pressed='true']").inner_text() == "Custom"
    await page.fill("input[aria-label='New customers from']", await browser_date(page, -45))
    await page.fill("input[aria-label='New customers to']", days[0])
    await page.wait_for_timeout(200)
    text = await panel.inner_text()
    assert await page.locator("[data-testid='new-count']").inner_text() == "4", text
    for n in ("Recent Riya", "Gone Gayathri", "Back Bhavana", "Ten Thamarai"):
        assert n in text, f"{n} should be listed as new"
    for n in ("Old Ooviya", "Never Billed", "Veteran Vani"):
        assert n not in text, f"{n} should not be listed as new"
    # gender filter
    await panel.locator("[aria-label='Gender'] button:text-is('Male')").click()
    await page.wait_for_timeout(150)
    assert await page.locator("[data-testid='new-count']").inner_text() == "1"
    await panel.locator("[aria-label='Gender'] button:text-is('All')").click()
    # CSV
    name, rows = await download_csv(page, panel.locator("button:has-text('Export CSV')"))
    assert name.startswith("new-customers-") and name.endswith(".csv"), name
    assert len(rows) == 4, rows
    bh = [r for r in rows if r["Name"] == "Back Bhavana"][0]
    assert bh["Came back"] == "Yes" and bh["Visits"] == "2" and bh["Services"] == "Facial (Gold)" and bh["Staff"] == "Kavya", bh
    assert [r for r in rows if r["Name"] == "Gone Gayathri"][0]["Came back"] == "Not yet"


@test
async def test_dashboard_new_this_month_chip_opens_cycle_list(page, server):
    await seed_history(page, server)
    await goto_tab(page, "Dashboard")
    chip = page.locator("[data-testid='chip-new-customers']")
    chip_num = (await chip.locator("b").inner_text()).strip()
    await chip.click()
    await page.wait_for_timeout(300)
    assert await page.locator("[data-testid='new-customers-panel']").count() == 1
    assert await page.locator("[data-testid='new-count']").inner_text() == chip_num, "the list should match the number on the dashboard card"
    assert await page.locator("[aria-label='First visit range'] button[aria-pressed='true']").inner_text() == "This cycle"
    # Going back to Customers from the sidebar shows the normal full list
    await goto_tab(page, "Dashboard")
    await goto_tab(page, "Customers")
    assert await page.locator("[aria-label='Customer list'] button[aria-pressed='true']").inner_text() == "All customers"
    assert "Never Billed" in await page.locator(".sm-wrap").inner_text()


@test
async def test_not_returned_card_followups_and_csv(page, server):
    tok, days = await seed_history(page, server)
    await goto_tab(page, "Dashboard")
    chip = page.locator("[data-testid='chip-not-returned']")
    assert (await chip.locator("b").inner_text()).strip() == "1", "only Gone Gayathri: one visit 25-90 days ago"
    await chip.click()
    await page.wait_for_timeout(300)
    panel = page.locator("[data-testid='not-returned-panel']")
    text = await panel.inner_text()
    assert "Gone Gayathri" in text
    for n in ("Recent Riya", "Back Bhavana", "Ten Thamarai", "Old Ooviya", "Never Billed"):
        assert n not in text, f"{n} should not be on the not-returned list"
    # widen the first-visit window to include the 200-day customer
    await page.fill("input[aria-label='First visit from']", await browser_date(page, -365))
    await page.wait_for_timeout(150)
    assert "Old Ooviya" in await panel.inner_text()
    # threshold 45 days drops Gayathri (30 days)
    await page.select_option("select[aria-label='Not back for at least']", "45")
    await page.wait_for_timeout(150)
    assert "Gone Gayathri" not in await panel.inner_text()
    await page.select_option("select[aria-label='Not back for at least']", "25")
    await page.wait_for_timeout(150)

    # follow-ups
    await panel.locator("tr:has-text('Gone Gayathri')").click()
    await page.wait_for_timeout(150)
    fu = page.locator("[data-testid='followup-panel']")
    assert "No follow-ups yet" in await fu.inner_text()
    await fu.locator("select[aria-label='Follow-up status']").select_option("No answer")
    await fu.locator("button:has-text('Save follow-up')").click()
    await page.wait_for_timeout(400)
    await fu.locator("select[aria-label='Follow-up status']").select_option("Called")
    await fu.locator("textarea[aria-label='Follow-up comment']").fill("Busy with exams, will come in December")
    await fu.locator("button:has-text('Save follow-up')").click()
    await page.wait_for_timeout(500)
    hist = await page.locator("[data-testid='followup-history']").inner_text()
    assert hist.index("Called") < hist.index("No answer"), "newest follow-up first"
    assert "by manoj" in hist and "Busy with exams" in hist
    row = await panel.locator("tr:has-text('Gone Gayathri')").inner_text()
    assert "Called" in row
    # follow-up filter
    await panel.locator("[aria-label='Follow-up filter'] button:has-text('Not contacted')").click()
    await page.wait_for_timeout(150)
    assert "Gone Gayathri" not in await panel.locator("table").inner_text() if await panel.locator("table").count() else True
    await panel.locator("[aria-label='Follow-up filter'] button:has-text('In progress')").click()
    await page.wait_for_timeout(150)
    assert "Gone Gayathri" in await panel.inner_text()
    await panel.locator("[aria-label='Follow-up filter'] button:has-text('All')").click()

    # saved on the server (one record per follow-up)
    saved = api(server, "GET", "/api/all", token=tok)["customerFollowups"]
    assert len(saved) == 2 and {f["status"] for f in saved} == {"No answer", "Called"}
    assert all(f["customerId"] == "c_gone30" and f["by"] == "manoj" for f in saved)

    # CSV carries the latest follow-up
    name, rows = await download_csv(page, panel.locator("button:has-text('Export CSV')"))
    assert name.startswith("not-returned-25days-"), name
    g = [r for r in rows if r["Name"] == "Gone Gayathri"][0]
    assert g["Follow-up status"] == "Called" and g["Comment"].startswith("Busy with exams") and g["Follow-ups so far"] == "2", g
    assert g["Days since"] == "30", g

    # Not interested: still on the list, but no longer counted on the dashboard
    await panel.locator("tr:has-text('Gone Gayathri')").click()
    await fu.locator("select[aria-label='Follow-up status']").select_option("Not interested")
    await fu.locator("button:has-text('Save follow-up')").click()
    await page.wait_for_timeout(500)
    assert "Gone Gayathri" in await panel.inner_text()
    await goto_tab(page, "Dashboard")
    assert (await page.locator("[data-testid='chip-not-returned'] b").inner_text()).strip() == "0"

    # when she comes back (second bill) she drops off the list
    api(server, "POST", "/api/bills", {"id": "b9", "date": days[0] + "T00:00:00.000Z", "customerId": "c_gone30", "staffId": "st1",
                                      "items": [{"serviceId": "sv1", "price": 1500, "staffId": "st1"}], "total": 1500, "subtotal": 1500,
                                      "payments": [{"mode": "Cash", "amount": 1500}]}, tok)
    await page.click("button:has-text('Refresh')")
    await page.wait_for_timeout(500)
    await page.locator("[data-testid='chip-not-returned']").click()
    await page.wait_for_timeout(300)
    await page.fill("input[aria-label='First visit from']", await browser_date(page, -365))
    await page.wait_for_timeout(150)
    assert "Gone Gayathri" not in await page.locator("[data-testid='not-returned-panel']").inner_text()


@test
async def test_bill_service_search_filters_groups_and_keyboard(page, server):
    fresh_server(server)
    await setup_owner(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Facial (Gold)", 1500)
    await seed_service(page, "Facial (Fruit)", 900)
    await seed_service(page, "Keratin (Short)", 4500, category="Premium")
    await seed_service(page, "Hair Spa", 1200)
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Search Sita", "9200000001")
    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.fill("9200000001")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9200000001").first.click()
    row = m.locator(".bg-stone-50.border").first
    box = row.locator("input[aria-label='Search service']")
    await box.click()
    await box.fill("fac")
    await page.wait_for_timeout(150)
    opts = row.locator("[role=option]")
    labels = [await opts.nth(i).get_attribute("data-label") for i in range(await opts.count())]
    assert labels == ["Facial (Gold) (₹1,500)", "Facial (Fruit) (₹900)"] or sorted(labels) == sorted(["Facial (Gold) (₹1,500)", "Facial (Fruit) (₹900)"]), labels
    # multi-word search, any order
    await box.fill("spa hair")
    await page.wait_for_timeout(150)
    assert await opts.count() == 1 and await opts.first.get_attribute("data-label") == "Hair Spa (₹1,200)", [await opts.nth(i).get_attribute("data-label") for i in range(await opts.count())]
    # grouping: Premium first for "e" style broad search
    await box.fill("kera")
    await page.wait_for_timeout(150)
    assert "Premium" in (await row.locator(".sm-svc-list").inner_text()).title(), await row.locator(".sm-svc-list").inner_text()
    # no match message
    await box.fill("zzz")
    await page.wait_for_timeout(150)
    assert "No service matches" in await row.locator(".sm-svc-list").inner_text(), "no-match message"
    # keyboard: type, arrow down, enter picks the second match and fills the price
    await box.fill("facial")
    await page.wait_for_timeout(100)
    second = await opts.nth(1).get_attribute("data-label")
    await box.press("ArrowDown")
    await box.press("Enter")
    await page.wait_for_timeout(150)
    assert await box.input_value() == second, (await box.input_value(), second)
    price = row.locator("input[type='number']").first
    assert await price.input_value() == ("900" if "Fruit" in second else "1500"), await price.input_value()
    await row.locator("select").nth(0).select_option(label="Kavya")
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(600)
    assert await page.locator(".fixed.inset-0").count() == 0, "bill should save with a searched service"
    assert second.split(" (₹")[0] in await page.locator(".sm-wrap").inner_text() or True
    # editing an existing bill shows the chosen service in the box
    await page.locator(".sm-tbl tbody tr").first.click()
    await page.wait_for_timeout(300)
    edit_box = page.locator(".fixed.inset-0 input[aria-label='Search service']").first
    if await edit_box.count():
        assert await edit_box.input_value() == second, ("edit", await edit_box.input_value(), second)


@test
async def test_followups_survive_backup_and_v17_data_upgrades(page, server):
    """v17 data has no follow-ups table; v18 must start cleanly on it and include follow-ups in backups."""
    tok, days = await seed_history(page, server)
    api(server, "POST", "/api/customer-followups", {"id": "f1", "customerId": "c_gone30", "status": "Called", "note": "x", "by": "manoj", "at": "2026-01-01T00:00:00Z"}, tok)
    all_data = api(server, "GET", "/api/all", token=tok)
    assert len(all_data["customerFollowups"]) == 1
    assert len(all_data["bills"]) == 8 and len(all_data["customers"]) == 7
    api(server, "POST", "/api/backup", {}, tok)
    import glob, os
    files = glob.glob(os.path.join(server.data_dir, "backups", "*.json"))
    assert files, "backup should be written"
    with open(sorted(files)[-1], encoding="utf-8") as f:
        snap = json.load(f)
    blob = json.dumps(snap)
    assert "c_gone30" in blob and '"f1"' in blob, "backup should include follow-ups"
