"""v18.1: faster Customers list (one-pass stats, 100 rows at a time) and compressed server responses."""
import gzip
import json
import urllib.request

from framework import test
from helpers import setup_owner, goto_tab
from test_v18_features import api, token_for, fresh_server, add_customer, add_bill


@test
async def test_customers_list_pages_and_stats_match(page, server):
    fresh_server(server)
    await setup_owner(page, server)
    tok = token_for(server)
    api(server, "POST", "/api/staff", {"id": "st1", "name": "Kavya"}, tok)
    api(server, "POST", "/api/services", {"id": "sv1", "name": "Haircut", "price": 300, "category": "Regular"}, tok)
    for i in range(250):
        add_customer(server, tok, f"c{i:03d}", "Unique Uma" if i == 7 else f"Cust {i:03d}", f"93{i:08d}")
    add_bill(server, tok, "b1", "c007", "2026-10-01", "sv1", "st1", 300)
    add_bill(server, tok, "b2", "c007", "2026-11-15", "sv1", "st1", 450)
    await page.reload(); await page.wait_for_timeout(300)
    await page.fill("input >> nth=0", "manoj"); await page.fill("input >> nth=1", "pass123456")
    await page.click("button:has-text('Log In')"); await page.wait_for_timeout(700)
    await goto_tab(page, "Customers")
    rows = page.locator(".sm-wrap table tbody tr")
    assert await rows.count() == 100, await rows.count()
    txt = await page.locator(".sm-wrap").inner_text()
    assert "Showing 100 of 250" in txt, txt[-400:]
    await page.click("button:has-text('Show more')"); await page.wait_for_timeout(200)
    assert await rows.count() == 250, await rows.count()
    assert await page.locator("button:has-text('Show more')").count() == 0
    # search still finds anyone, including past the first page, and resets paging
    await page.fill("input[aria-label='Search customers']", "Unique Uma"); await page.wait_for_timeout(300)
    assert await rows.count() == 1, await rows.count()
    row = await rows.first.inner_text()
    assert "15 Nov 2026" in row and "₹750" in row and "\t2\t" in row.replace("  ", "\t") or (" 2" in row and "₹750" in row), row
    await page.fill("input[aria-label='Search customers']", "9300000249"); await page.wait_for_timeout(300)
    assert await rows.count() == 1 and "Cust 249" in await rows.first.inner_text()
    await page.fill("input[aria-label='Search customers']", ""); await page.wait_for_timeout(300)
    assert await rows.count() == 100, "clearing the search goes back to the first 100"


@test
async def test_server_compresses_large_responses(page, server):
    fresh_server(server)
    await setup_owner(page, server)
    tok = token_for(server)
    for i in range(40):  # responses under 2 KB are sent as they are
        add_customer(server, tok, f"g{i}", f"Gzip Test {i}", f"94{i:08d}")
    for path, hdrs in (("/api/all", {"X-Auth-Token": tok}), ("/", {})):
        req = urllib.request.Request(server.url + path, headers={"Accept-Encoding": "gzip", **hdrs})
        with urllib.request.urlopen(req) as r:
            assert r.headers.get("Content-Encoding") == "gzip", path
            body = gzip.decompress(r.read())
        if path == "/api/all":
            assert "customers" in json.loads(body)
        else:
            assert b"<html" in body.lower()[:500] or b"<!doctype" in body.lower()[:100]
        # a client that doesn't ask for gzip gets plain data
        with urllib.request.urlopen(urllib.request.Request(server.url + path, headers=hdrs)) as r:
            assert r.headers.get("Content-Encoding") is None
            r.read()
