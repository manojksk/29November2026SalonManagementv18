from framework import test
from helpers import setup_owner


@test
async def test_owner_setup_reaches_dashboard(page, server):
    await setup_owner(page, server)
    assert await page.locator("[data-testid=dashboard]").count() == 1, "should land on the Dashboard after setup"
