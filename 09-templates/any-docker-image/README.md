# Start a sandbox from any public Docker image

Start Ubuntu 24.04 directly from Docker Hub, time the create call and ask Ubuntu which release and architecture it runs.

**Done when:** it prints the create time, `Ubuntu 24.04` with its release details and the architecture reported by `dpkg`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 25 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/any-docker-image/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/any-docker-image/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";

const image = "ubuntu:24.04";
const start = performance.now();
const sbx = await Sandbox.create({ image, timeoutMs: 5 * 60_000 });
try {
  const seconds = (performance.now() - start) / 1000;
  console.log(`Sandbox ${sbx.sandboxId} created from ${image} in ${seconds.toFixed(2)} s`);

  const release = await sbx.commands.run('. /etc/os-release && echo "$PRETTY_NAME"');
  const arch = await sbx.commands.run("dpkg --print-architecture");
  console.log(release.stdout.trim());
  console.log(`Architecture: ${arch.stdout.trim()}`);
} finally {
  await sbx.kill();
}
```

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time

from blinkvm import Sandbox

image = "ubuntu:24.04"
start = time.perf_counter()
with Sandbox.create(image=image, timeout=300) as sbx:
    seconds = time.perf_counter() - start
    print(f"Sandbox {sbx.sandbox_id} created from {image} in {seconds:.2f} s")

    release = sbx.commands.run('. /etc/os-release && echo "$PRETTY_NAME"')
    arch = sbx.commands.run("dpkg --print-architecture")
    print(release.stdout.strip())
    print(f"Architecture: {arch.stdout.strip()}")
```

## What you'll see

```text
Sandbox sbx_ljdbe5vxjunt created from ubuntu:24.04 in 21.10 s
Ubuntu 24.04.5 LTS
Architecture: amd64
```

## How it works

- Pass the public image reference as `image` to `Sandbox.create`. Change `ubuntu:24.04` and the commands together to try another image.
- The timer measures one create call. The first run for an image digest can start on a dedicated machine. Later runs can use a prepared template, so your time may differ.
- `commands.run` reads `/etc/os-release` and calls `dpkg` inside Ubuntu. `kill()` or leaving the Python `with` block deletes the sandbox.

## Next steps

- [Build a template with your tools and a ready-checked server](../custom-template/)
- [Run a local project’s tests in a sandbox](../../01-start-here/run-local-project/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Start a sandbox from any public Docker image" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/09-templates/any-docker-image/typescript
3. npm install && node index.ts
4. Done when: it prints the create time, `Ubuntu 24.04` with its release details and the architecture reported by `dpkg`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
