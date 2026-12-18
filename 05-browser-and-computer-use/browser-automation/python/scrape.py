# Runs inside the sandbox with the Playwright the template ships.
import json

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1200, "height": 640}, device_scale_factor=2)
    # The web server started a moment ago; retry until it answers.
    for attempt in range(51):
        try:
            page.goto("http://localhost:8000/")
            break
        except Exception:
            if attempt == 50:
                raise
            page.wait_for_timeout(200)
    page.locator(".product").first.wait_for()
    page.screenshot(path="/home/user/page.png")
    rows = [
        {
            "name": card.locator(".name").inner_text().strip(),
            "price": float(card.locator(".price").inner_text().replace("$", "")),
            "stock": card.locator(".stock").inner_text().strip(),
        }
        for card in page.locator(".product").all()
    ]
    with open("/home/user/rows.json", "w") as f:
        json.dump(rows, f, indent=2)
    print(f'Chromium loaded "{page.title()}" and found {len(rows)} products')
    browser.close()
