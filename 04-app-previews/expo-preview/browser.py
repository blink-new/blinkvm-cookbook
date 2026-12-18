import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    try:
        page.goto(os.environ["PREVIEW_URL"], timeout=90_000)
    except Exception:
        raise RuntimeError("Preview navigation failed") from None
    count = page.get_by_text("of 8 glasses")
    expect(count).to_have_text("5 of 8 glasses", timeout=15_000)
    before = count.inner_text()
    page.get_by_role("button", name="Add a glass", exact=True).click()
    expect(count).to_have_text("6 of 8 glasses")
    print("Add a glass:", before, "→", count.inner_text())
    browser.close()
