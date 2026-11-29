from framework import test
from helpers import setup_owner, login, goto_tab


@test
async def test_wrong_password_shows_error_not_crash(page, server):
    await setup_owner(page, server)
    await page.click("button:has-text('Log out')")
    await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "manoj")
    await page.fill("input >> nth=1", "wrongpassword")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(400)
    text = await page.inner_text("body")
    assert "log in" in text.lower(), "should stay on the login screen, not crash or proceed"


@test
async def test_seeded_admin_account_logs_in(page, server):
    await login(page, server)
    await page.click("button:has-text('Log out')")
    await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "admin")
    await page.fill("input >> nth=1", "admin")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(500)
    text = await page.inner_text("#root")
    assert "admin" in text.lower() and await page.locator("[data-testid=dashboard]").count() == 1, "seeded admin/admin account should log in automatically"


@test
async def test_admin_sees_pnl_regular_owner_does_not(page, server):
    await login(page, server)
    text = await page.inner_text("#root")
    assert "Admin — P&L" not in text, "regular owner login must NOT see the Admin P&L nav item"

    await page.click("button:has-text('Log out')")
    await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "admin")
    await page.fill("input >> nth=1", "admin")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(500)
    text = await page.inner_text("#root")
    assert "Admin — P&L" in text, "admin login must see the Admin P&L nav item"


@test
async def test_team_access_login_shares_data(page, server):
    await login(page, server)
    await goto_tab(page, "Customers")
    await page.click("button:has-text('+ New Customer')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Shared Customer")
    await m.locator("input").nth(1).fill("9000000001")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)

    await goto_tab(page, "Backup")
    team_card = page.locator("text=Team Access").locator("xpath=ancestor::div[contains(@class,'bg-white')][1]")
    await team_card.locator("input").nth(0).fill("manager1")
    await team_card.locator("input").nth(1).fill("managerpass1")
    await team_card.locator("button:has-text('Add Login')").click()
    await page.wait_for_timeout(400)

    await page.click("button:has-text('Log out')")
    await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "manager1")
    await page.fill("input >> nth=1", "managerpass1")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(500)
    await goto_tab(page, "Customers")
    text = await page.inner_text("#root")
    assert "Shared Customer" in text, "a second login should see data the first login created"
