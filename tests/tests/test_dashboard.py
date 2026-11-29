import datetime

from framework import test
from helpers import setup_owner, login, goto_tab, seed_staff, seed_service, seed_customer, create_simple_bill


@test
async def test_dashboard_appointment_lands_on_correct_day_in_ist(page, server):
    """Direct regression test for the reported bug: an appointment created
    for a specific date must appear under THAT day's card, not shifted by
    one day due to timezone conversion through UTC. Uses Thursday of the
    current week (by the browser's IST clock) so the test never goes stale."""
    await setup_owner(page, server)
    thursday = await page.evaluate("""() => {
        const d = new Date(); const day = d.getDay(); const diff = (day === 0 ? -6 : 1 - day) + 3;
        d.setDate(d.getDate() + diff); const pad = n => String(n).padStart(2, '0');
        return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    }""")
    await goto_tab(page, "Appointments")
    await page.click("button:has-text('+ New Appointment')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Norita")
    await m.locator("input").nth(1).fill("7890272542")
    await m.locator("input[type=datetime-local]").fill(thursday + "T11:00")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)

    await goto_tab(page, "Dashboard")
    card = page.locator(f"[data-testid=day-{thursday}]")
    assert await card.count() == 1, "this week's strip should have a card for Thursday " + thursday
    assert "1 appt" in await card.inner_text(), "Thursday's card should count Norita's appointment"
    await card.click()
    await page.wait_for_timeout(200)
    assert "Norita" in await page.locator("[data-testid=dash-day-list]").inner_text(), "appointment must list under the day it was booked for, not a neighbouring day"


@test
async def test_dashboard_revenue_and_service_mix_use_real_data(page, server):
    await login(page, server)
    await seed_staff(page, "Kavya")
    await seed_service(page, "Hair Spa", 2000, category="Premium")
    await seed_customer(page, "Priya", "9876500010")
    await create_simple_bill(page, "9876500010", "Hair Spa (₹2,000)", "Kavya")

    await goto_tab(page, "Dashboard")
    text = await page.inner_text("#root")
    assert "2,000" in await page.locator("[data-testid=kpi-gross]").inner_text(), "gross sales should reflect the real bill"
    assert "Premium 1 (100%)" in text, "Service Mix should show 100% Premium since the only bill was premium"


async def _browser_now_plus(page, minutes=0, hours=0):
    """Returns a datetime-local-formatted string for 'now + offset', using the
    BROWSER's own clock (which we deliberately simulate as IST) -- not
    Python's local clock, which runs on this sandbox's actual UTC system
    time and would otherwise disagree with the browser by 5:30 hours."""
    return await page.evaluate(
        """(offsetMs) => {
            const d = new Date(Date.now() + offsetMs);
            const pad = n => String(n).padStart(2, '0');
            return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate())
                + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        }""",
        (minutes * 60 + hours * 3600) * 1000,
    )


@test
async def test_dashboard_appointment_reminder_within_2_hours(page, server):
    await login(page, server)
    soon = await _browser_now_plus(page, minutes=45)
    await goto_tab(page, "Appointments")
    await page.click("button:has-text('+ New Appointment')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Ravi Kumar")
    await m.locator("input").nth(1).fill("9111111111")
    await m.locator("input[type=datetime-local]").fill(soon)
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)

    await goto_tab(page, "Dashboard")
    card = page.locator("[data-testid=dash-reminders]")
    card_text = await card.inner_text()
    assert "Ravi Kumar" in card_text, "an appointment 45 minutes away should show in the reminder card"
    assert "Send Reminder" in card_text


@test
async def test_dashboard_followup_due_overdue_and_soon(page, server):
    await login(page, server)
    today = await page.evaluate("() => { const d = new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }")
    overdue_time = await page.evaluate("() => { const d = new Date(Date.now() - 3600000); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }")
    soon_time = await page.evaluate("() => { const d = new Date(Date.now() + 30*60000); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }")

    await goto_tab(page, "Enquiries")
    for name, phone, t in [("OverdueLead", "9222200001", overdue_time), ("SoonLead", "9222200002", soon_time)]:
        await page.click("button:has-text('+ New Enquiry')")
        await page.wait_for_timeout(200)
        m = page.locator(".fixed.inset-0")
        await m.locator("input").nth(0).fill(name)
        await m.locator("input").nth(1).fill(phone)
        await m.locator("label:has-text('Follow-up Date')").locator("input").fill(today)
        await m.locator("label:has-text('Follow-up Time')").locator("input").fill(t)
        await m.locator("button:has-text('Save')").click()
        await page.wait_for_timeout(400)

    await goto_tab(page, "Dashboard")
    card = page.locator("[data-testid=dash-followups]")
    card_text = await card.inner_text()
    assert "OverdueLead" in card_text and "Overdue" in card_text
    assert "SoonLead" in card_text and "within 2 hrs" in card_text
