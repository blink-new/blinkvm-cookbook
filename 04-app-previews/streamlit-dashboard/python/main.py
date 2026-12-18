# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import sys
import time
from urllib.parse import urlsplit

from blinkvm import Sandbox, SandboxError


def start(template):
    # The first start of a template can return 503 while it warms up.
    deadline = time.monotonic() + 75
    while True:
        try:
            return Sandbox.create(template, timeout=300)
        except SandboxError as error:
            if error.status != 503 or time.monotonic() >= deadline:
                raise
            time.sleep(3)


with start("streamlit") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/app/app.py", '''import streamlit as st

st.set_page_config(page_title="Bike rentals", layout="wide")
st.title("Bike rentals")
st.caption("North pier station  /  June 1–14  /  Sample data")
rides = [48, 56, 43, 68, 72, 105, 94, 62, 54, 73, 82, 89, 126, 118]
week = sum(rides[7:])
a, b, c = st.columns(3)
a.metric("Last 7 days", week, f"{week - sum(rides[:7]):+} vs previous week", border=True)
b.metric("Daily average", round(week / 7), border=True)
c.metric("Busiest day", f"June {rides.index(max(rides)) + 1}", border=True)
st.subheader("Rentals by day")
st.bar_chart({"June": list(range(1, 15)), "Rides": rides},
             x="June", y="Rides", color="#087F76", height=280)
''')

    # Streamlit renders the chart after a browser connects.
    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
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
''')
        try:
            url = urlsplit(sbx.ports.preview_url(8501))
            check = browser.commands.run(
                "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=60
            )
        except Exception:
            # The command error can include the signed URL in its stderr.
            raise RuntimeError("Chromium could not verify the rental dashboard") from None
        print(check.stdout.strip())

    print("Preview host:", url.hostname)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
