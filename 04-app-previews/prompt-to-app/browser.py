import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    try:
        page.goto(os.environ["PREVIEW_URL"])
    except Exception:
        raise RuntimeError("Preview navigation failed") from None
    print(page.get_by_role("heading", name="Tip calculator", exact=True, level=1).inner_text())
    people = page.get_by_label("People", exact=True)
    total = page.locator("output")
    expect(people).to_have_value("3")
    expect(total).to_be_visible()
    expect(total).to_have_text("$38.40")
    print("3 people:", total.inner_text())
    people.fill("4")
    expect(people).to_have_value("4")
    expect(total).to_have_text("$28.80")
    expect(total).to_be_visible()
    print("4 people:", total.inner_text())
    browser.close()
