# Run code in a cloud sandbox and delete it automatically

Start a Linux microVM in under a second, run a command, write and read a file, then delete it.

**Done when:** it prints `Sandbox deleted` after showing the sandbox's Linux and Python versions and the file it wrote.

![Started in 0.37 s. Ran a command, wrote and read a file](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 1–2 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run the Python version with nothing to clone ([uv](https://docs.astral.sh/uv/)):

   ```sh
   uv run https://raw.githubusercontent.com/blink-new/blinkvm-cookbook/main/01-start-here/hello-sandbox/python/main.py
   ```

3. Or get the code for every variant:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/hello-sandbox
   ```

4. Run the TypeScript variant (Node 22.18 or later, runs in about 1 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 2 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Run code in a cloud sandbox and delete it automatically" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/01-start-here/hello-sandbox/typescript
   3. npm install && node index.ts
   4. Done when: it prints `Sandbox deleted` after showing the sandbox's Linux and Python versions and the file it wrote.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";

const started = Date.now();
// The sandbox deletes itself after 5 minutes, even if this program crashes first.
const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} started in ${((Date.now() - started) / 1000).toFixed(2)} s`);
try {
  const result = await sbx.commands.run("uname -srm && python3 --version");
  console.log(result.stdout.trim());

  await sbx.files.write("/home/user/hello.txt", "Hello from BlinkVM");
  console.log(await sbx.files.read("/home/user/hello.txt"));
} finally {
  await sbx.kill();
  console.log("Sandbox deleted");
}
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-8640472b76d0-2ab048261dd56ad6 started in 0.37 s
Linux 6.18.67 x86_64
Python 3.12.16
Hello from BlinkVM
Sandbox deleted
```

## How it works

- `Sandbox.create()` starts a microVM from the default template (Debian with Python, Node and git) and answers once it is ready.
- `commands.run` runs a shell command and returns its exit code, stdout and stderr; `files.write` and `files.read` move text and bytes.
- `timeoutMs` (Python: `timeout`) deletes the sandbox on its own if your program dies first, and `kill()` (or leaving the `with` block) deletes it now. You pay per second only while it runs.

## Next steps

- [Run a local project's tests in a sandbox](../run-local-project/)
- [Let Claude or GPT run Python to answer questions and draw charts](../../02-code-interpreter/model-code-interpreter/)
- [The SDK reference](https://blinkvm.dev/docs/sdks/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
