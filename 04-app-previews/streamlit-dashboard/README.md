# Publish a Streamlit dashboard from a sandbox

Turn 14 days of bike rental counts into a live bar chart, then open the signed link in Chromium to verify the dashboard.

**Done when:** the browser reads `Bike rentals` and `Weekly rides: 604` from the live dashboard.

![The Bike rentals dashboard shows 604 rides in the last week and a teal bar chart of daily rentals for June 1–14.](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | Python, TypeScript | a BlinkVM key |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview open so you can open it for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/streamlit-dashboard
   ```

3. Run any variant:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`
   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### Python: `python/main.py`

```python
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
    url = urlsplit(sbx.ports.preview_url(8501))

    # Streamlit renders the chart after a browser connects.
    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"])
    print(page.get_by_role("heading", level=1).inner_text())
    page.get_by_text("Rides", exact=True).wait_for()
    print("Weekly rides:", page.get_by_text("604", exact=True).inner_text())
    browser.close()
''')
        check = browser.commands.run(
            "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=60
        )
        print(check.stdout.strip())

    print("Preview host:", url.netloc)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
```

<details>
<summary><b>TypeScript</b>: <code>typescript/index.ts</code></summary>

```ts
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
```

</details>

## What you'll see

```text
Sandbox h-a249d984c2f5-c99d4d5d14f84621 is ready
Browser sandbox h-d23eb912a0d2-0f3d450ec4ea7158 is ready
Bike rentals
Weekly rides: 604
Preview host: 8501-h-a249d984c2f5-c99d4d5d14f84621.blinkvm.dev
```

## How it works

- `Sandbox.create("streamlit")` starts Streamlit on port 8501. `files.write` replaces `/home/user/app/app.py` with the dashboard.
- `ports.preview_url` (TypeScript `ports.previewUrl`) signs the URL. Streamlit sends the chart over a WebSocket after the browser connects.
- `commands.run` opens the URL in a second sandbox with Playwright. Chromium reads the heading and weekly total and waits for the chart’s Rides axis.
- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.

## Next steps

- [Turn a prompt into a running web app with a live preview](../prompt-to-app/)
- [Explore the template gallery](https://blinkvm.dev/docs/sandboxes/templates/gallery/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Publish a Streamlit dashboard from a sandbox" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/streamlit-dashboard/python
3. uv run main.py
4. Done when: the browser reads `Bike rentals` and `Weekly rides: 604` from the live dashboard.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
