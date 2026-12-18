# Edit a running React app and share a live preview URL

Replace a React component in a running Vite project and share a signed link to an interactive color palette.

**Done when:** it prints `Next palette: Coastal dusk → Alpine lake` and the preview host. Open the link and click **Next palette** to switch colors.

![Coastal dusk shows five swatches from navy to coral, their hex codes and a Next palette button.](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 9 s | under $0.001 | TypeScript, Python | a BlinkVM key |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview open so you can open it for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/live-app-preview
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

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

const sbx = await start("vite-react");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/src/App.tsx", `import { useState } from "react";

const palettes = {
  "Coastal dusk": ["#152E47", "#28797D", "#9ED6CB", "#FFCD82", "#EE735B"],
  "Alpine lake": ["#123F3E", "#518779", "#C9D6AC", "#E3EAF0", "#87ABCF"],
};

export default function App() {
  const [dusk, setDusk] = useState(true);
  const name = dusk ? "Coastal dusk" : "Alpine lake";
  return <main style={{position:"fixed", inset:0, background:"#F7F5EF", display:"grid", placeItems:"center"}}>
    <section style={{width:"min(88vw, 880px)", textAlign:"left", color:"#152E47"}}>
      <strong style={{letterSpacing:3, fontSize:13}}>FIELD NOTES / PALETTES</strong>
      <h1 style={{font:"bold clamp(36px, 7vw, 80px) Georgia", margin:"14px 0 32px", color:"inherit"}}>{name}</h1>
      <div style={{display:"flex", borderRadius:20, overflow:"hidden"}}>
        {palettes[name].map(hex => <div key={hex} style={{flex:1, background:"white", textAlign:"center"}}>
          <div style={{height:"32vh", background:hex}} />
          <code style={{display:"block", padding:"18px 0", fontSize:"min(2.5vw, 16px)"}}>{hex}</code>
        </div>)}
      </div>
      <button style={{marginTop:32, background:"#152E47", color:"white", padding:"14px 24px",
        fontSize:16, border:0, borderRadius:32, cursor:"pointer"}} onClick={() => setDusk(!dusk)}>
        Next palette →
      </button>
    </section>
  </main>;
}`);

  const url = new URL(await sbx.ports.previewUrl(5173));
  const browser = await start("playwright");
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    await browser.files.write("/tmp/check.py", `import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"], timeout=60_000)
    heading = page.get_by_role("heading", level=1)
    expect(heading).to_have_text("Coastal dusk", timeout=15_000)
    before = heading.inner_text()
    page.get_by_role("button", name="Next palette").click()
    expect(heading).to_have_text("Alpine lake")
    print("Next palette:", before, "→", heading.inner_text())
    browser.close()
`);
    const check = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 100_000,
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

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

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


with start("vite-react") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/app/src/App.tsx", '''import { useState } from "react";

const palettes = {
  "Coastal dusk": ["#152E47", "#28797D", "#9ED6CB", "#FFCD82", "#EE735B"],
  "Alpine lake": ["#123F3E", "#518779", "#C9D6AC", "#E3EAF0", "#87ABCF"],
};

export default function App() {
  const [dusk, setDusk] = useState(true);
  const name = dusk ? "Coastal dusk" : "Alpine lake";
  return <main style={{position:"fixed", inset:0, background:"#F7F5EF", display:"grid", placeItems:"center"}}>
    <section style={{width:"min(88vw, 880px)", textAlign:"left", color:"#152E47"}}>
      <strong style={{letterSpacing:3, fontSize:13}}>FIELD NOTES / PALETTES</strong>
      <h1 style={{font:"bold clamp(36px, 7vw, 80px) Georgia", margin:"14px 0 32px", color:"inherit"}}>{name}</h1>
      <div style={{display:"flex", borderRadius:20, overflow:"hidden"}}>
        {palettes[name].map(hex => <div key={hex} style={{flex:1, background:"white", textAlign:"center"}}>
          <div style={{height:"32vh", background:hex}} />
          <code style={{display:"block", padding:"18px 0", fontSize:"min(2.5vw, 16px)"}}>{hex}</code>
        </div>)}
      </div>
      <button style={{marginTop:32, background:"#152E47", color:"white", padding:"14px 24px",
        fontSize:16, border:0, borderRadius:32, cursor:"pointer"}} onClick={() => setDusk(!dusk)}>
        Next palette →
      </button>
    </section>
  </main>;
}''')

    url = urlsplit(sbx.ports.preview_url(5173))
    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"], timeout=60_000)
    heading = page.get_by_role("heading", level=1)
    expect(heading).to_have_text("Coastal dusk", timeout=15_000)
    before = heading.inner_text()
    page.get_by_role("button", name="Next palette").click()
    expect(heading).to_have_text("Alpine lake")
    print("Next palette:", before, "→", heading.inner_text())
    browser.close()
''')
        check = browser.commands.run(
            "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=100
        )
        print(check.stdout.strip())

    print("Preview host:", url.netloc)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
```

</details>

## What you'll see

```text
Sandbox h-a89d9e2ff1d1-7dba14ed07389afd is ready
Browser sandbox h-6d76fd5e24ee-b4c6fac8a1737a9c is ready
Next palette: Coastal dusk → Alpine lake
Preview host: 5173-h-a89d9e2ff1d1-7dba14ed07389afd.blinkvm.dev
```

## How it works

- `Sandbox.create("vite-react")` starts Vite on port 5173. `files.write` replaces `src/App.tsx` while the server runs.
- `ports.previewUrl` (Python `ports.preview_url`) signs the link. `commands.run` opens it in Chromium in a second `playwright` sandbox, clicks **Next palette** and checks that the heading changes from Coastal dusk to Alpine lake.
- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.
- Swap `vite-react` for `nextjs` or `vue` in `Sandbox.create`. For Next.js edit `src/app/page.tsx` and preview port 3000. For Vue edit `src/App.vue` and preview port 5173.

## Next steps

- [Generate the component with Claude](../prompt-to-app/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)
- [Explore the template gallery](https://blinkvm.dev/docs/sandboxes/templates/gallery/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Edit a running React app and share a live preview URL" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/live-app-preview/typescript
3. npm install && node index.ts
4. Done when: it prints `Next palette: Coastal dusk → Alpine lake` and the preview host. Open the link and click **Next palette** to switch colors.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
