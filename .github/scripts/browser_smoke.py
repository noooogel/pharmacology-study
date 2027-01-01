"""Synthetic desktop/mobile browser regression for the static study site."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit
import re
import json
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
raw=(ROOT/"star-map/graph-data.js").read_text(encoding="utf-8")
edge_rows=json.loads(raw[raw.index("{"):].strip().rstrip(";"))["edges"]
counts={"all":len(edge_rows), "drug":sum(e["mode"]=="drug" for e in edge_rows), "disease":sum(e["mode"]=="disease" for e in edge_rows)}

def check(browser, base, width):
    page = browser.new_page(viewport={"width": width, "height": 900}, device_scale_factor=1)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(base + "/#ch-04")
    expect(page.locator("#ch-04 h1")).to_be_visible()
    assert page.locator("#catalog [data-ch]").count() == 48
    page.locator('[data-tab="tasks"]').click()
    task = page.locator("input[data-task]").first
    task_id = task.get_attribute("data-task")
    task.check()
    expect(page.locator(f'input[data-task="{task_id}"]')).to_be_checked()
    page.reload()
    page.locator('[data-tab="tasks"]').click()
    expect(page.locator(f'input[data-task="{task_id}"]')).to_be_checked()

    page.goto(base + "/#ch-02")
    expect(page.locator("#ch-02 h1")).to_be_visible()
    page.get_by_role("button", name="课堂辨析", exact=True).click()
    expect(page.get_by_role("heading", name="效价强度与效能：分别看横轴与平台")).to_be_visible()
    assert page.locator(".atlas figure:visible").count() == 1
    assert page.locator(".atlas figure:visible svg").count() == 1
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+2"), "main horizontal overflow"
    page.locator('[data-tab="quiz"]').click()
    assert page.locator('input[data-q="02-ppt-q01"]').count() == 4

    page.goto(base + "/star-map/#edge=lecture-a20-metro-giardia")
    expect(page.locator("#networkCount")).to_contain_text(f"{counts['all']} 关系")
    expect(page.locator("#details")).to_contain_text("老师课件")
    expect(page.locator("#graph .map-link.selected")).to_have_count(1)
    assert page.locator("#graph .map-node.dim").count() > 0
    assert page.locator("#graph .map-link.lit").count() > 0
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth+2"), "graph horizontal overflow"
    link = page.locator("#details a.jump-link")
    expect(link).to_be_visible()
    href = link.get_attribute("href")
    anchor = urlsplit(href).fragment
    assert re.fullmatch(r"kp-\d{2}-\d{2}-\d{2}", anchor)
    link.click()
    expect(page.locator("#"+anchor)).to_be_visible()
    expect(page.locator("#"+anchor)).to_have_class(re.compile("star-highlight"))
    expect(page.locator("#starEntry")).to_have_text("返回星图")
    page.locator("#starEntry").click()
    expect(page.locator("#graph .map-link.selected")).to_have_count(1)
    page.locator("#drugBtn").click()
    expect(page.locator("#networkCount")).to_contain_text(f"{counts['drug']} 关系")
    page.locator("#diseaseBtn").click()
    expect(page.locator("#networkCount")).to_contain_text(f"{counts['disease']} 关系")
    page.goto(base + "/#ch-04")
    page.locator('[data-tab="tasks"]').click()
    expect(page.locator(f'input[data-task="{task_id}"]')).to_be_checked()
    assert not errors, errors
    print(f"PASS {width}px: 48 chapters, synthetic progress retained, authored chart and quiz, star focus, exact item/return, both graph modes, no page errors")
    page.close()

if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(ROOT)))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch(headless=True)
            try:
                for width in (1280, 390):
                    check(browser, f"http://127.0.0.1:{server.server_port}", width)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
