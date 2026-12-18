# Build a template with your tools and a ready-checked server

Install jq in a Python image, generate a JSON endpoint and fetch it as soon as a sandbox starts.

**Done when:** it prints separate build and create times, then `HTTP 200 — {"status":"ready","tool":"jq"}` on the first request.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 85 s | under $0.002 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/custom-template/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/custom-template/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox, Template, waitForPort } from "@blinkdotnew/blinkvm";

const name = `status-${crypto.randomUUID()}`;
const template = Template()
  .fromImage("python:3.12-slim")
  .aptInstall(["jq"])
  .runCmd(`mkdir /site && jq -nc '{status:"ready",tool:"jq"}' > /site/status.json`)
  .startCommand("python -m http.server 8000 --directory /site", waitForPort(8000));

try {
  const start = performance.now();
  try {
    const build = await Template.build(template, name, { fetch, buildSize: "small-x64", timeoutMs: 360_000 });
    const elapsed = (performance.now() - start) / 1000;
    console.log(`Build sandbox ${build.buildSandboxId}`);
    console.log(`Template ${name} built in ${elapsed.toFixed(2)} s`);
  } catch (error) {
    // A failed build can leave its build sandbox behind.
    if (await Template.exists(name)) {
      const info = await Template.getInfo(name);
      if ("buildSandboxId" in info && typeof info.buildSandboxId === "string") {
        await Sandbox.kill(info.buildSandboxId);
      }
    }
    throw error;
  }

  const creating = performance.now();
  const sbx = await Sandbox.create(name, { timeoutMs: 5 * 60_000 });
  try {
    const seconds = (performance.now() - creating) / 1000;
    console.log(`Sandbox ${sbx.sandboxId} created in ${seconds.toFixed(2)} s`);
    const response = await sbx.ports.fetch(8000, "/status.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    console.log(`HTTP ${response.status} — ${(await response.text()).trim()}`);
  } finally {
    await sbx.kill();
  }
} finally {
  await Template.delete(name); // Drop this line to keep the template.
}
```

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time
from contextlib import ExitStack
from uuid import uuid4

from blinkvm import Sandbox, Template, wait_for_port

name = f"status-{uuid4()}"
template = (
    Template()
    .from_image("python:3.12-slim")
    .apt_install(["jq"])
    .run_cmd("""mkdir /site && jq -nc '{status:"ready",tool:"jq"}' > /site/status.json""")
    .start_command("python -m http.server 8000 --directory /site", wait_for_port(8000))
)

with ExitStack() as cleanup:
    cleanup.callback(Template.delete, name)  # Drop this line to keep the template.
    start = time.perf_counter()
    try:
        build = Template.build(template, name, build_size="small-x64", timeout=360)
    except Exception:
        # A failed build can leave its build sandbox behind.
        if Template.exists(name):
            builder = Template.get_info(name).get("buildSandboxId")
            if builder:
                Sandbox.kill(builder)
        raise
    elapsed = time.perf_counter() - start
    print(f"Build sandbox {build.build_sandbox_id}")
    print(f"Template {name} built in {elapsed:.2f} s")

    creating = time.perf_counter()
    with Sandbox.create(name, timeout=300) as sbx:
        print(f"Sandbox {sbx.sandbox_id} created in {time.perf_counter() - creating:.2f} s")
        response = sbx.ports.fetch(8000, "/status.json")
        response.raise_for_status()
        print(f"HTTP {response.status_code} — {response.text.strip()}")
```

## What you'll see

```text
Build sandbox sbx_une2k2ihc3pp
Template status-5274d9f2-d528-4d49-a8bf-2775cfe609a9 built in 66.58 s
Sandbox h-d23eb912a0d2-939c6855e255a6c7 created in 7.99 s
HTTP 200 — {"status":"ready","tool":"jq"}
```

## How it works

- `Template().fromImage` selects Python. `aptInstall` adds jq and `runCmd` uses it to write a JSON file once at build time.
- `startCommand` launches the server in each sandbox. Its `waitForPort(8000)` check waits for a listener before the first request. Python uses `start_command` and `wait_for_port`.
- `Template.build` waits for the image. The second timer measures only `Sandbox.create`, and `ports.fetch` reads the JSON over the private port.
- To reuse the template, keep its printed name and remove the `Template.delete` line. Pass that name to `Sandbox.create` for later runs.

## Next steps

- [Start a sandbox from any public Docker image](../any-docker-image/)
- [Manage template versions](https://blinkvm.dev/docs/sandboxes/templates/manage/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Build a template with your tools and a ready-checked server" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/09-templates/custom-template/typescript
3. npm install && node index.ts
4. Done when: it prints separate build and create times, then `HTTP 200 — {"status":"ready","tool":"jq"}` on the first request.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
