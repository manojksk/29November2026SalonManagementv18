import asyncio
import urllib.request
import json

from framework import test
from helpers import (setup_owner, login, goto_tab, seed_staff, seed_service,
                      seed_customer, create_simple_bill, pick_service)


@test
async def test_basic_bill_creation_and_invoice_number(page, server):
    await setup_owner(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Priya", "9876543210")
    await create_simple_bill(page, "9876543210", "Haircut (₹300)", "Kavya")
    text = await page.inner_text("#root")
    assert "INV-00001" in text
    assert "300" in text


@test
async def test_couple_on_one_bill_splits_staff_credit_correctly(page, server):
    """The core scenario that motivated per-service staff assignment: two
    people on one bill, attended by two different staff. Each staff's own
    report must show only their own service, never the whole bill."""
    await login(page, server)
    await seed_staff(page, "Ramesh")
    await seed_service(page, "Hair Spa", 1500, category="Premium")
    await seed_customer(page, "Deepa", "9111111111")

    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill("9111111111")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9111111111").first.click()
    await page.wait_for_timeout(150)

    rows = m.locator(".bg-stone-50.border")
    row1 = rows.nth(0)
    await pick_service(row1, "Haircut (₹300)")
    await row1.locator("select").nth(0).select_option(label="Kavya")

    await m.locator("button:has-text('+ Add another service')").click()
    await page.wait_for_timeout(200)
    row2 = rows.nth(1)
    await pick_service(row2, "Hair Spa (₹1,500)")
    await row2.locator("select").nth(0).select_option(label="Ramesh")

    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(500)

    # Verify Reports > Service Provider splits credit correctly, not double-counting
    await goto_tab(page, "Reports")
    date_inputs = page.locator("input[type=date]")
    await date_inputs.nth(0).fill("2020-01-01")
    await date_inputs.nth(1).fill("2030-12-31")
    await page.wait_for_timeout(300)
    await page.click("button:has-text('Service Provider')")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    idx_k = text.find("Kavya")
    idx_r = text.find("Ramesh")
    assert "300" in text[idx_k:idx_k + 100], "Kavya should be credited only her ₹300 Haircut"
    assert "1,500" in text[idx_r:idx_r + 100], "Ramesh should be credited only his ₹1,500 Hair Spa"
    assert "1,800" not in text[idx_k:idx_k + 100], "Kavya must NOT be credited the full combined bill"


@test
async def test_edit_bill_preserves_invoice_number(page, server):
    await login(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Priya", "9876500002")
    await create_simple_bill(page, "9876500002", "Haircut (₹300)", "Kavya")

    await page.click("text=INV-00001")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    discount_input = m.locator("input[type=number]").nth(1)  # 0=item price, 1=discount%
    await discount_input.fill("10")
    await m.locator("button:has-text('Update Bill')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "INV-00001" in text, "invoice number must not change on edit"
    assert "270" in text, "10% discount on 300 should give 270"


@test
async def test_delete_bill_removes_it(page, server):
    import re
    await login(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Priya", "9876500003")
    await create_simple_bill(page, "9876500003", "Haircut (₹300)", "Kavya")

    text = await page.inner_text("#root")
    invoice_numbers = re.findall(r"INV-\d{5}", text)
    assert invoice_numbers, "expected at least one invoice number visible after creating a bill"
    newest_invoice = invoice_numbers[0]

    await page.click(f"text={newest_invoice}")
    await page.wait_for_timeout(300)
    await page.locator(".fixed.inset-0").locator("button:has-text('Delete Bill')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert newest_invoice not in text, f"{newest_invoice} should be gone after deleting it"


@test
async def test_retail_product_sale_deducts_stock(page, server):
    await login(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Priya", "9876500004")

    # Add stock: 20 units of a retail product
    await goto_tab(page, "Product Inventory")
    await page.locator("label:has-text('Vendor Name')").locator("input").fill("Beauty Mart")
    await page.locator("label:has-text('Product')").first.locator("input").fill("Argan Serum")
    await page.locator("label:has-text('Quantity')").locator("input").fill("20")
    await page.locator("label:has-text('Landing Price')").locator("input").fill("400")
    await page.locator("label:has-text('Sale Price')").locator("input").fill("650")
    await page.click("button:has-text('Save Stock Entry')")
    await page.wait_for_timeout(500)

    # Sell 3 units via Billing
    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill("9876500004")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9876500004").first.click()
    await page.wait_for_timeout(150)
    row = m.locator(".bg-stone-50.border").first
    await pick_service(row, "Haircut (₹300)")
    await row.locator("select").nth(0).select_option(label="Kavya")
    await m.locator("button:has-text('+ Add a retail product sold')").click()
    await page.wait_for_timeout(200)
    retail_select = m.locator("select:has(option:has-text('Argan Serum'))").last
    assert await retail_select.count() == 1, "the retail product picker should list the stocked Argan Serum"
    opt_label = (await retail_select.locator("option:has-text('Argan Serum')").first.inner_text()).strip()
    assert "20 left" in opt_label, f"Argan Serum should show 20 in stock, got: {opt_label}"
    await retail_select.select_option(label=opt_label)
    await page.wait_for_timeout(150)
    # the retail quantity box is the number input with min=1 (the last number input is the payment amount)
    qty_inputs = m.locator("input[type=number][min='1']")
    await qty_inputs.last.fill("3")
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(1200)  # allow the background stock-refresh to complete

    await goto_tab(page, "Product Inventory")
    await page.click("button:has-text('Current Stock')")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    assert "17" in text, "stock should auto-deduct from 20 to 17 after selling 3"


@test
async def test_concurrent_bills_never_collide_on_invoice_number(page, server):
    """Direct API stress test mirroring the exact race condition that was
    found and fixed for invoice numbering earlier in this app's history."""
    await login(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 300)
    await seed_customer(page, "Priya", "9876500005")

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
    status, all_data = req("GET", "/api/all", token=token)
    staff_id = all_data["staff"][0]["id"]
    service_id = all_data["services"][0]["id"]
    customer_id = all_data["customers"][0]["id"]

    results = []

    async def create_one(i):
        loop = asyncio.get_event_loop()
        status, out = await loop.run_in_executor(
            None, req, "POST", "/api/bills",
            {"id": f"race{i}", "date": "2026-08-15T10:00:00Z", "customerId": customer_id, "staffId": staff_id,
             "items": [{"serviceId": service_id, "price": 300, "staffId": staff_id, "durationMins": 30}],
             "subtotal": 300, "discountPercent": 0, "discountAmount": 0, "total": 300,
             "productAmount": 0, "makeupAdvance": 0, "offerCode": "", "paymentMode": "Cash"},
            token,
        )
        results.append(out.get("invoiceNumber"))

    await asyncio.gather(*(create_one(i) for i in range(20)))
    assert len(results) == 20
    assert len(set(results)) == 20, f"expected 20 unique invoice numbers, got duplicates: {sorted(results)}"
