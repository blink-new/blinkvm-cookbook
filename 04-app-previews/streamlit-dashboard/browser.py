import os
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    try:
        page.goto(os.environ["PREVIEW_URL"])
    except Exception:
        raise RuntimeError("Preview navigation failed") from None
    print(page.get_by_role("heading", name="Bike rentals", exact=True, level=1).inner_text())
    page.get_by_text("Rides", exact=True).wait_for()
    print("Weekly rides:", page.get_by_text("604", exact=True).inner_text())
    browser.close()
