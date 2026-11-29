from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff, seed_service


@test
async def test_staff_crud_with_targets(page, server):
    await setup_owner(page, server)
    await seed_staff(page, "Kavya", daily_target=4000, incentive_pct=5, monthly_target=50000)
    text = await page.inner_text("#root")
    assert "Kavya" in text

    await page.click("text=Kavya")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Weekday Daily Target')").locator("input").fill("4500")
    await m.locator("label:has-text('Weekend Daily Target')").locator("input").fill("7000")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)

    await page.click("text=Kavya")
    await page.wait_for_timeout(300)
    val = await page.locator(".fixed.inset-0").locator("label:has-text('Weekday Daily Target')").locator("input").input_value()
    assert val == "4500", "Weekday target edit should persist"
    val = await page.locator(".fixed.inset-0").locator("label:has-text('Weekend Daily Target')").locator("input").input_value()
    assert val == "7000", "Weekend target edit should persist"
    await page.locator(".fixed.inset-0").locator("button:has-text('Cancel')").click()


@test
async def test_staff_removal(page, server):
    await login(page, server)
    await seed_staff(page, "Temp Staff")
    await page.click("text=Temp Staff")
    await page.wait_for_timeout(300)
    await page.locator(".fixed.inset-0").locator("button:has-text('Remove')").click()
    await page.wait_for_timeout(350)
    text = await page.inner_text("#root")
    assert "Temp Staff" not in text


@test
async def test_service_crud_and_premium_category(page, server):
    await login(page, server)
    await seed_service(page, "Haircut", 300, category="Regular")
    await seed_service(page, "Hair Spa", 1500, category="Premium")
    text = await page.inner_text("#root")
    assert "Haircut" in text and "Hair Spa" in text
