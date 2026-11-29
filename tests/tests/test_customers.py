import asyncio
import urllib.request
import json

from framework import test
from helpers import setup_owner, login, goto_tab, seed_customer


@test
async def test_create_edit_customer(page, server):
    await setup_owner(page, server)
    await seed_customer(page, "Priya Sharma", "9876543210", gender="Female")
    text = await page.inner_text("#root")
    assert "Priya Sharma" in text

    await page.click("text=Priya Sharma")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Priya S. Updated")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)
    text = await page.inner_text("#root")
    assert "Priya S. Updated" in text


@test
async def test_duplicate_phone_blocked_in_ui(page, server):
    await login(page, server)
    await seed_customer(page, "Original Customer", "9876500001")

    await goto_tab(page, "Customers")
    await page.click("button:has-text('+ New Customer')")
    await page.wait_for_timeout(200)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Duplicate Attempt")
    await m.locator("input").nth(1).fill("9876500001")
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)

    # should NOT have saved -- modal should still be open (validation blocked it)
    still_open = await page.locator(".fixed.inset-0").count() > 0
    assert still_open, "duplicate phone should block the save and keep the form open for correction"
    if still_open:
        await page.locator(".fixed.inset-0").locator("button:has-text('Cancel')").click()
        await page.wait_for_timeout(200)
    text = await page.inner_text("#root")
    assert "Duplicate Attempt" not in text
    assert "Original Customer" in text


@test
async def test_editing_own_unchanged_phone_is_allowed(page, server):
    await login(page, server)
    await seed_customer(page, "Self Edit Customer", "9111111111")
    await page.click("text=Self Edit Customer")
    await page.wait_for_timeout(300)
    m = page.locator(".fixed.inset-0")
    await m.locator("input").nth(0).fill("Self Edit Renamed")
    # phone field left unchanged
    await m.locator("button:has-text('Save')").click()
    await page.wait_for_timeout(350)
    still_open = await page.locator(".fixed.inset-0").count() > 0
    assert not still_open, "editing a customer's own unchanged phone must not trigger a false duplicate error"
    text = await page.inner_text("#root")
    assert "Self Edit Renamed" in text


@test
async def test_concurrent_duplicate_phone_creates_exactly_one_winner(page, server):
    """Direct API stress test: 15 simultaneous creates with the same new phone
    number must result in exactly one success -- this is the exact class of
    race condition found and fixed earlier in this app's history."""
    await login(page, server)  # also seeds the session token indirectly; we use raw HTTP below instead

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

    results = []

    async def create_one(i):
        loop = asyncio.get_event_loop()
        status, out = await loop.run_in_executor(
            None, req, "POST", "/api/customers",
            {"id": f"race{i}", "name": f"Racer{i}", "phone": "9222233334",
             "dob": "", "gender": "", "joinDate": "2026-01-01",
             "membershipPlanId": "", "membershipStart": "", "membershipEnd": ""},
            token,
        )
        results.append(status)

    await asyncio.gather(*(create_one(i) for i in range(15)))
    successes = results.count(201)
    assert successes == 1, f"expected exactly 1 success out of 15 concurrent same-phone creates, got {successes}: {results}"
