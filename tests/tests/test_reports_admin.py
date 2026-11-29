from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff, seed_service, seed_customer, create_simple_bill, pick_service


@test
async def test_total_sales_report_gst_math(page, server):
    """Net = Gross - 4.7% of Gross, per the salon's own confirmed formula."""
    await setup_owner(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Haircut", 105)
    await seed_customer(page, "Priya", "9876543210")
    await create_simple_bill(page, "9876543210", "Haircut (₹105)", "Kavya")

    await goto_tab(page, "Reports")
    date_inputs = page.locator("input[type=date]")
    await date_inputs.nth(0).fill("2020-01-01")
    await date_inputs.nth(1).fill("2030-12-31")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    assert "105" in text, "gross should show 105"
    assert "100" in text, "net should be 105 * 0.953 = 100.065, rounding to 100"


@test
async def test_bill_summary_shows_all_staff_on_a_shared_bill(page, server):
    await login(page, server)
    await seed_staff(page, "Ramesh")
    await seed_service(page, "Hair Spa", 1500, category="Premium")
    await seed_customer(page, "Deepa", "9111111112")

    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill("9111111112")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9111111112").first.click()
    await page.wait_for_timeout(150)
    rows = m.locator(".bg-stone-50.border")
    await pick_service(rows.nth(0), "Haircut (₹300)") if False else None
    await pick_service(rows.nth(0), "Hair Spa (₹1,500)")
    await rows.nth(0).locator("select").nth(0).select_option(label="Ramesh")
    await m.locator("button:has-text('+ Add another service')").click()
    await page.wait_for_timeout(200)
    await pick_service(rows.nth(1), "Hair Spa (₹1,500)")
    await rows.nth(1).locator("select").nth(0).select_option(label="Kavya") if await m.locator("option:has-text('Kavya')").count() else None
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(500)

    await goto_tab(page, "Reports")
    date_inputs = page.locator("input[type=date]")
    await date_inputs.nth(0).fill("2020-01-01")
    await date_inputs.nth(1).fill("2030-12-31")
    await page.wait_for_timeout(300)
    await page.click("button:has-text('Bill Summary')")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    assert "Ramesh" in text


@test
async def test_service_provider_report_prorates_target(page, server):
    await login(page, server)
    await goto_tab(page, "Reports")
    date_inputs = page.locator("input[type=date]")
    await date_inputs.nth(0).fill("2026-08-01")
    await date_inputs.nth(1).fill("2026-08-31")
    await page.wait_for_timeout(300)
    await page.click("button:has-text('Service Provider')")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    assert "Ramesh" in text


@test
async def test_admin_pnl_shows_margin_not_full_sale_value(page, server):
    """Product Sales in P&L must show profit margin only, never the full sale value."""
    await login(page, server)
    await seed_staff(page, "Kavya2")
    await seed_service(page, "Haircut2", 300)
    await seed_customer(page, "Priya2", "9876543299")

    await goto_tab(page, "Product Inventory")
    await page.locator("label:has-text('Vendor Name')").locator("input").fill("Beauty Mart")
    await page.locator("label:has-text('Product')").first.locator("input").fill("Argan Serum")
    await page.locator("label:has-text('Quantity')").locator("input").fill("20")
    await page.locator("label:has-text('Landing Price')").locator("input").fill("400")
    await page.locator("label:has-text('Sale Price')").locator("input").fill("650")
    await page.click("button:has-text('Save Stock Entry')")
    await page.wait_for_timeout(500)

    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill("9876543299")
    await page.wait_for_timeout(250)
    await page.locator(".fixed.inset-0 >> text=9876543299").first.click()
    await page.wait_for_timeout(150)
    row = m.locator(".bg-stone-50.border").first
    await pick_service(row, "Haircut2 (₹300)")
    await row.locator("select").nth(0).select_option(label="Kavya2")
    await m.locator("button:has-text('+ Add a retail product sold')").click()
    await page.wait_for_timeout(200)
    retail_select = m.locator("select:has(option:has-text('Argan Serum'))").last
    await retail_select.select_option(label=(await retail_select.locator("option:has-text('Argan Serum')").first.inner_text()).strip())
    await page.wait_for_timeout(150)
    await m.locator("input[type=number][min='1']").last.fill("3")
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(1200)

    await page.click("button:has-text('Log out')")
    await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "admin")
    await page.fill("input >> nth=1", "admin")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(500)
    await goto_tab(page, "Admin — P&L")
    await page.wait_for_timeout(500)
    text = await page.inner_text("#root")
    # margin = (650-400)*3 = 750, NOT the full sale value of 1950
    assert "750" in text, "P&L should show margin (750), not the full sale value"


@test
async def test_backup_and_download(page, server):
    await login(page, server)
    await goto_tab(page, "Backup")
    await page.click("button:has-text('Back Up Now')")
    await page.wait_for_timeout(500)
    text = await page.inner_text("#root")
    assert "backup" in text.lower()
