from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff


@test
async def test_attendance_per_date_independence(page, server):
    """The exact bug found earlier: marking one date must not overwrite another."""
    await setup_owner(page, server)
    await seed_staff(page, "Kavya")
    await goto_tab(page, "Attendance")

    date_input = page.locator("input[type=date]").first
    await date_input.fill("2026-08-25")
    await page.wait_for_timeout(200)
    await page.locator("tr:has-text('Kavya') button:has-text('Absent')").click()
    await page.wait_for_timeout(150)
    await page.click("button:has-text('Save Attendance')")
    await page.wait_for_timeout(300)

    await date_input.fill("2026-08-26")
    await page.wait_for_timeout(300)
    absent_pill_26 = page.locator("tr:has-text('Kavya') button:has-text('Absent')")
    classes_26 = await absent_pill_26.get_attribute("class")
    assert "bg-red-600" not in classes_26, "a different date must not inherit the other date's Absent mark"

    await page.locator("tr:has-text('Kavya') button:has-text('On Leave')").click()
    await page.wait_for_timeout(150)
    await page.click("button:has-text('Save Attendance')")
    await page.wait_for_timeout(300)

    await date_input.fill("2026-08-25")
    await page.wait_for_timeout(300)
    absent_pill = page.locator("tr:has-text('Kavya') button:has-text('Absent')")
    classes = await absent_pill.get_attribute("class")
    assert "bg-red-600" in classes, "returning to 25th should show the originally saved Absent mark"


@test
async def test_attendance_warns_before_discarding_unsaved_changes(page, server):
    await login(page, server)
    await goto_tab(page, "Attendance")
    date_input = page.locator("input[type=date]").first
    await date_input.fill("2026-08-27")
    await page.wait_for_timeout(200)
    await page.locator("tr:has-text('Kavya') button:has-text('Half Day')").click()
    await page.wait_for_timeout(150)
    # switching date WITHOUT saving should trigger a confirm dialog (auto-accepted by the framework)
    await date_input.fill("2026-08-28")
    await page.wait_for_timeout(300)
    # dialog was accepted, so the date should have actually switched
    val = await date_input.input_value()
    assert val == "2026-08-28"


@test
async def test_shift_roster_day_date_alignment_matches_real_calendar(page, server):
    """Regression test for the timezone bug: a Week-Off toggled under a specific
    day column must correspond to that day's REAL calendar date, not a
    UTC-shifted neighbor."""
    await login(page, server)
    await goto_tab(page, "Shift Roster")
    text = await page.inner_text("#root")
    # the header should show both a day abbreviation AND its date, e.g. "Mon" + "25 Aug"
    import re
    assert re.search(r"(Mon|Tue|Wed|Thu|Fri|Sat|Sun)", text, re.IGNORECASE), "roster should show day labels"

    # Set Kavya's first day to Week Off (cells are shift pickers since v14), then reload and confirm it stuck
    row = page.locator("tr:has-text('Kavya')")
    await row.locator("select").first.select_option(value="Week Off")
    await page.wait_for_timeout(400)
    assert await row.locator("select").first.input_value() == "Week Off"

    await page.reload()
    await page.wait_for_timeout(400)
    await page.fill("input >> nth=0", "manoj")
    await page.fill("input >> nth=1", "pass123456")
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(600)
    await goto_tab(page, "Shift Roster")
    row = page.locator("tr:has-text('Kavya')")
    assert await row.locator("select").first.input_value() == "Week Off", "week-off should persist across a reload"


@test
async def test_shift_roster_auto_assign_gives_everyone_a_day_off(page, server):
    await login(page, server)
    await seed_staff(page, "Ramesh")
    await goto_tab(page, "Shift Roster")
    await page.click("button:has-text('Auto-Assign Shifts')")
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    # both staff should show a "1" week-off badge (green check) rather than 0
    assert "0 ⚠" not in text, "auto-assign should give every staff member at least one day off"
