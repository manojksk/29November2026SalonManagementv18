"""Shared helpers so individual test files stay short and readable."""
import re


async def setup_owner(page, server, username="manoj", password="pass123456"):
    """First-run setup: creates the owner account. Use this once per server."""
    await page.goto(server.url)
    await page.wait_for_timeout(400)
    await page.fill("input >> nth=0", username)
    await page.fill("input >> nth=1", password)
    await page.fill("input >> nth=2", password)
    await page.click("button:has-text('Create Account')")
    await page.wait_for_timeout(600)


async def login(page, server, username="manoj", password="pass123456"):
    await page.goto(server.url)
    await page.wait_for_timeout(400)
    await page.fill("input >> nth=0", username)
    await page.fill("input >> nth=1", password)
    await page.click("button:has-text('Log In')")
    await page.wait_for_timeout(600)


async def goto_tab(page, label):
    await page.click(f"button:has-text('{label}')")
    await page.wait_for_timeout(250)


async def modal(page):
    return page.locator(".fixed.inset-0")


async def fill_field(page, label, value, tag="input"):
    """Fills the input/textarea/select immediately following a <label> containing `label`."""
    m = page.locator(".fixed.inset-0")
    await m.locator(f"label:has-text('{label}')").locator(tag).fill(value)


async def select_field(page, label, option_label):
    m = page.locator(".fixed.inset-0")
    await m.locator(f"label:has-text('{label}')").locator("select").select_option(label=option_label)


async def save_modal(page):
    await page.locator(".fixed.inset-0").locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)


async def close_modal_if_open(page):
    m = page.locator(".fixed.inset-0")
    if await m.count() > 0:
        cancel = m.locator("button:has-text('Cancel')")
        if await cancel.count() > 0:
            await cancel.click()
        await page.wait_for_timeout(200)


# ---------------------------------------------------------------- seeding --

async def seed_staff(page, name, phone="", daily_target=None, incentive_pct=None, monthly_target=None):
    await goto_tab(page, "Staff")
    await page.click("button:has-text('+ New Staff')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("label:has-text('Name')").locator("input").fill(name)
    if phone:
        await m.locator("label:has-text('Phone')").locator("input").fill(phone)
    if monthly_target is not None:
        await m.locator("label:has-text('Monthly Target')").locator("input").fill(str(monthly_target))
    if daily_target is not None:
        # v17: separate weekday (Mon-Fri) and weekend (Sat-Sun) targets; tests use the same value for both
        await m.locator("label:has-text('Weekday Daily Target')").locator("input").fill(str(daily_target))
        await m.locator("label:has-text('Weekend Daily Target')").locator("input").fill(str(daily_target))
    if incentive_pct is not None:
        await m.locator("label:has-text('Incentive %')").locator("input").fill(str(incentive_pct))
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)


async def seed_service(page, name, price, category="Regular"):
    await goto_tab(page, "Services")
    await page.click("button:has-text('+ New Service')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill(name)
    await m.locator("input").nth(1).fill(str(price))
    if category == "Premium":
        await m.locator("select").select_option(label="Premium")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)


async def seed_customer(page, name, phone, gender=None):
    await goto_tab(page, "Customers")
    await page.click("button:has-text('+ New Customer')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill(name)
    await m.locator("input").nth(1).fill(phone)
    if gender:
        selects = m.locator("select")
        if await selects.count() > 0:
            await selects.nth(0).select_option(label=gender)
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)


async def pick_service(row, label):
    """v18: bills use a searchable service box instead of a dropdown. `label` is 'Name (₹price)'."""
    inp = row.locator("input[aria-label='Search service']")
    await inp.click()
    await inp.fill(label.rsplit(" (", 1)[0])
    await row.locator(f"[role=option][data-label=\"{label}\"]").first.click()
    await row.page.wait_for_timeout(120)


async def create_simple_bill(page, customer_phone, service_label, staff_label):
    """Creates a one-line bill. Assumes the customer/service/staff already exist."""
    await goto_tab(page, "Billing")
    await page.click("button:has-text('+ New Bill')")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    picker = m.locator("input[placeholder='Search by phone or name…']")
    await picker.click()
    await picker.fill(customer_phone)
    await page.wait_for_timeout(250)
    await page.click(f"text={customer_phone}") if False else None
    # click the first dropdown match (the customer picker shows name+phone rows)
    await page.locator(".fixed.inset-0 >> text=" + customer_phone).first.click()
    await page.wait_for_timeout(150)
    row = m.locator(".bg-stone-50.border").first
    await pick_service(row, service_label)
    await row.locator("select").nth(0).select_option(label=staff_label)
    await m.locator("button:has-text('Save Bill')").click()
    await page.wait_for_timeout(500)


def extract_number(text):
    """Pulls the first integer-like number out of a string, ignoring commas/currency symbols."""
    m = re.search(r"[\d,]+", text)
    if not m:
        return None
    return int(m.group(0).replace(",", ""))
