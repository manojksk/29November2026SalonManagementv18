from framework import test
from helpers import setup_owner, login, goto_tab, seed_service


@test
async def test_enquiry_crud_with_followup_time(page, server):
    await setup_owner(page, server)
    await seed_service(page, "Hair Spa", 1500)
    await goto_tab(page, "Enquiries")
    await page.click("button:has-text('+ New Enquiry')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Meena")
    await m.locator("input").nth(1).fill("9111111111")
    await m.locator("label:has-text('Follow-up Date')").locator("input").fill("2026-08-30")
    await m.locator("label:has-text('Follow-up Time')").locator("input").fill("14:30")
    await m.locator("select").first.select_option(label="Hair Spa")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "Meena" in text and "14:30" in text, "follow-up time should save and display"


@test
async def test_enquiry_status_filter(page, server):
    await login(page, server)
    await goto_tab(page, "Enquiries")
    await page.click("button:has-text('+ New Enquiry')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Sunil")
    await m.locator("input").nth(1).fill("9222222222")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)

    await page.click("text=Sunil")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    selects = m.locator("select")
    count = await selects.count()
    await selects.nth(count - 1).select_option(label="Converted")  # Lead Status is last select
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)

    await page.click("button:has-text('Pending')")
    await page.wait_for_timeout(300)
    text = await page.inner_text("#root")
    assert "Sunil" not in text, "Converted enquiry should not show under Pending filter"


@test
async def test_enquiry_delete(page, server):
    await login(page, server)
    await goto_tab(page, "Enquiries")
    await page.click("button:has-text('+ New Enquiry')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("ToDelete")
    await m.locator("input").nth(1).fill("9333333333")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    await page.click("button:has-text('All')") if await page.locator("button:has-text('All')").count() else None
    await page.click("text=ToDelete")
    await page.wait_for_timeout(300)
    await page.locator(".fixed.inset-0").locator("button:has-text('Delete')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "ToDelete" not in text


@test
async def test_appointment_crud_and_whatsapp_same_button(page, server):
    await login(page, server)
    await goto_tab(page, "Appointments")
    await page.click("button:has-text('+ New Appointment')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Ravi Kumar")
    await m.locator("input").nth(1).fill("9444444444")
    await m.locator("button:has-text('Same')").click()
    await m.locator("input[type=datetime-local]").fill("2027-09-01T10:00")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "Ravi Kumar" in text
    assert "9444444444" in text, "WhatsApp number should be copied from contact number via the Same button"


@test
async def test_appointment_delete(page, server):
    await login(page, server)
    await goto_tab(page, "Appointments")
    await page.click("button:has-text('+ New Appointment')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("DeleteMe")
    await m.locator("input").nth(1).fill("9555555555")
    await m.locator("input[type=datetime-local]").fill("2027-09-02T11:00")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(400)
    await page.click("text=DeleteMe")
    await page.wait_for_timeout(300)
    await page.locator(".fixed.inset-0").locator("button:has-text('Delete')").click()
    await page.wait_for_timeout(400)
    text = await page.inner_text("#root")
    assert "DeleteMe" not in text
