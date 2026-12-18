import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const sbx = await start("streamlit");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/app.py", `import streamlit as st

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
`);
  const url = new URL(await sbx.ports.previewUrl(8501));

  // Streamlit renders the chart after a browser connects.
  const browser = await start("playwright");
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    await browser.files.write("/tmp/check.py", `import os
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"])
    print(page.get_by_role("heading", level=1).inner_text())
    page.get_by_text("Rides", exact=True).wait_for()
    print("Weekly rides:", page.get_by_text("604", exact=True).inner_text())
    browser.close()
`);
    const check = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 60_000,
    });
    console.log(check.stdout.trim());
  } finally {
    await browser.kill();
  }

  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
