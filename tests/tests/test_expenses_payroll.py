from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff, seed_service, seed_customer, create_simple_bill


@test
async def test_expense_crud(page, server):
    await setup_owner(page, server)
    await goto_tab(page, "Expenses")
    await page.click("button:has-text('+ New Expense')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Category')").locator("input").fill("Rent")
    await m.locator("label:has-text('Amount')").locator("input").fill("25000")
    await m.locator("label:has-text('Mode')").locator("input").fill("Bank Transfer")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "25,000" in text

    await page.locator("tr", has_text="Rent").click()
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Amount')").locator("input").fill("26000")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "26,000" in text


@test
async def test_expense_delete(page, server):
    await login(page, server)
    await goto_tab(page, "Expenses")
    await page.click("button:has-text('+ New Expense')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Category')").locator("input").fill("Supplies")
    await m.locator("label:has-text('Amount')").locator("input").fill("500")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    await page.locator("tr", has_text="Supplies").click()
    await page.wait_for_timeout(300)
    await page.locator(".fixed.inset-0").locator("button:has-text('Delete')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "Supplies" not in text


@test
async def test_ot_and_incentive_formulas_with_real_sales(page, server):
    """Verified against the confirmed formulas: OT is ₹50/hr prorated by the
    minute beyond a 9-hour day (only once overtime reaches 30 min), and
    incentive is the staff's % of real net sales for that specific day,
    only if that day's sales meet the daily target."""
    await login(page, server)
    await seed_staff(page, "Kavya", daily_target=4000, incentive_pct=5)
    await seed_service(page, "Hair Spa", 4300)
    await seed_customer(page, "Priya", "9876543210")
    await create_simple_bill(page, "9876543210", "Hair Spa (₹4,300)", "Kavya")

    await goto_tab(page, "OT & Incentives")
    time_inputs = page.locator("input[type=time]")
    await time_inputs.nth(0).fill("10:00")
    await time_inputs.nth(1).fill("20:30")  # 10.5 hours -> 90 min OT
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    low = text.lower()

    idx_ot = low.find("ot pay")
    assert "75" in text[idx_ot:idx_ot + 25], "90 min OT at Rs50/hr prorated should be Rs75"
    idx_net = low.find("net sales (")  # the StatCard label specifically, not the intro paragraph's mention of "net sales"
    # v17 fix: Net Sales = Gross - 4.7% GST rule (same as Reports): 4300 x 0.953 = 4097.9 -> Rs4,098
    assert "4,098" in text[idx_net:idx_net + 40], "Net Sales should be the real bill's gross (4300) minus 4.7% GST = 4,098"
    assert "Gross ₹4,300" in text, "the gross figure should be shown alongside, so the GST deduction is visible"
    idx_inc = low.find("incentive earned")
    assert "205" in text[idx_inc:idx_inc + 30], "4098 net sales x 5% incentive should be Rs205 (target 4000 met)"


@test
async def test_ot_below_minimum_threshold_pays_zero(page, server):
    await login(page, server)
    await goto_tab(page, "OT & Incentives")
    time_inputs = page.locator("input[type=time]")
    await time_inputs.nth(0).fill("10:00")
    await time_inputs.nth(1).fill("19:20")  # 9h20m = 20 min OT, below the 30-min minimum
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    low = text.lower()
    idx_ot = low.find("ot pay")
    assert "₹0" in text[idx_ot:idx_ot + 25], "20 minutes of overtime is below the 30-min minimum and should pay Rs0"


@test
async def test_incentive_not_paid_below_daily_target(page, server):
    await login(page, server)
    await goto_tab(page, "Staff")
    await page.click("button:has-text('+ New Staff')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Name')").locator("input").fill("Ramesh")
    await m.locator("label:has-text('Weekday Daily Target')").locator("input").fill("10000")
    await m.locator("label:has-text('Weekend Daily Target')").locator("input").fill("10000")
    await m.locator("label:has-text('Incentive %')").locator("input").fill("5")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)

    await goto_tab(page, "OT & Incentives")
    await page.locator("label:has-text('Staff')").locator("select").select_option(label="Ramesh")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    low = text.lower()
    idx_inc = low.find("incentive earned")
    assert "₹0" in text[idx_inc:idx_inc + 30], "no sales at all today should mean 0 incentive since target (10000) isn't met"


@test
async def test_save_payroll_record_persists(page, server):
    await login(page, server)
    await goto_tab(page, "OT & Incentives")
    await page.click("button:has-text('Save to Payroll')")
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "Saved Payroll History" in text
    # a row should now exist in the history table below
    row_count = await page.locator("table tbody tr").count()
    assert row_count >= 1, "saving to payroll should add a row to the history table"
