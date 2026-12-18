# Publish a Streamlit dashboard from a sandbox

Turn 14 days of bike rental counts into a live bar chart, then open the signed link in Chromium to verify the dashboard.

**Done when:** the browser reads `Bike rentals` and `Weekly rides: 604` from the live dashboard.

![The Bike rentals dashboard shows 604 rides in the last week and a teal bar chart of daily rentals for June 1–14.](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | Python, TypeScript | a BlinkVM key |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview running for you to try for 60 s, which adds 60 s and about $0.0010.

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

3. Run the Python variant (uv, runs in about 10 s):

   ```sh
   cd python && uv run main.py
   ```

   Other variants, from the same folder:

   - **TypeScript** (Node 22.18 or later, runs in about 10 s): `cd typescript && npm install && node index.ts`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Publish a Streamlit dashboard from a sandbox" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/streamlit-dashboard/python
   3. uv run main.py
   4. Done when: the browser reads `Bike rentals` and `Weekly rides: 604` from the live dashboard.
   Then explain how python/main.py works and how I would use it in my project.
   ```

   </details>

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
from check import check_preview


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

    try:
        url = urlsplit(sbx.ports.preview_url(8501))
    except Exception:
        raise RuntimeError("Could not create the preview link") from None
    print(check_preview(url, start))
    print("Preview host:", url.hostname)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
```

Also used: [`python/check.py`](python/check.py), [`browser.py`](browser.py).

The other variant:

- **TypeScript**: [`typescript/index.ts`](typescript/index.ts), [`typescript/check.ts`](typescript/check.ts), [`browser.py`](browser.py)

## What you'll see

```text
Sandbox h-e67a09daf5ce-5f75be9651789e02 is ready
Browser sandbox h-6facc05f3187-e638b355840ed47e is ready
Bike rentals
Weekly rides: 604
Preview host: 8501-h-e67a09daf5ce-5f75be9651789e02.blinkvm.dev
```

## How it works

- `Sandbox.create("streamlit")` starts Streamlit on port 8501. `files.write` replaces `/home/user/app/app.py` with the dashboard.
- `ports.preview_url` (TypeScript `ports.previewUrl`) signs the URL. Streamlit sends the chart over a WebSocket after the browser connects.
- `commands.run` opens the URL in a second sandbox with Playwright. Chromium reads the heading and weekly total and waits for the chart’s Rides axis.

<details><summary>More details</summary>

- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.

</details>

## Next steps

- [Turn a prompt into a running web app with a live preview](../prompt-to-app/)
- [Explore the template gallery](https://blinkvm.dev/docs/sandboxes/templates/gallery/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
