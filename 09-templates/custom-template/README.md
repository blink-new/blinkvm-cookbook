# Build a template with your tools and a ready-checked server

Install jq in a Python image, generate a JSON endpoint and fetch it as soon as a sandbox starts.

**Done when:** it prints separate build and create times, then `HTTP 200 — {"status":"ready","tool":"jq"}` on the first request.

![Template answered HTTP 200. Built in 77.10 s, sandbox created in 6.57 s. {"status":"ready","tool":"jq"}](assets/card.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 85 s | under $0.002 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/custom-template
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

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
    const build = await Template.build(template, name, { buildSize: "small-x64", timeoutMs: 360_000 });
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

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Build sandbox sbx_kddot6xq4cev
Template status-42a97d75-8388-4517-8364-09741608c78b built in 77.10 s
Sandbox h-685c32e59929-29e57800b226ef0a created in 6.57 s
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

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
