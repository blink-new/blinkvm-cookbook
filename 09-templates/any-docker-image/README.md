# Start a sandbox from any public Docker image

Start Ubuntu 24.04 directly from Docker Hub, time the create call and ask Ubuntu which release and architecture it runs.

**Done when:** it prints the create time, `Ubuntu 24.04` with its release details and the architecture reported by `dpkg`.

![The Docker image ubuntu:24.04 booted as a sandbox in 21.34 s, reporting Ubuntu 24.04.5 LTS on amd64](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 25 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/any-docker-image
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 25 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 25 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Start a sandbox from any public Docker image" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/09-templates/any-docker-image/typescript
   3. npm install && node index.ts
   4. Done when: it prints the create time, `Ubuntu 24.04` with its release details and the architecture reported by `dpkg`.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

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

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox sbx_k36pryhtwdzb created from ubuntu:24.04 in 21.34 s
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

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
