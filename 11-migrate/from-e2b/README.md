# Run your existing E2B code on BlinkVM by changing two settings

Point unchanged E2B SDK code at BlinkVM with two environment variables: it creates a sandbox, runs a command, writes a file, runs code and kills it.

**Done when:** it prints `Hello from Linux`, the file it wrote, `runCode result: 10100` and `Sandbox killed`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   export E2B_API_KEY=$BLINK_SANDBOX_API_KEY
   export E2B_DOMAIN=blinkvm.dev
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/from-e2b
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install e2b==2.68.0 e2b-code-interpreter==2.11.15 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
// Unchanged E2B code. Only the environment differs: E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
import { Sandbox } from "@e2b/code-interpreter";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const cmd = await sbx.commands.run('echo "Hello from $(uname -s)"');
  console.log(cmd.stdout.trim());

  await sbx.files.write("/home/user/notes.txt", "written with files.write");
  console.log(`File says: ${await sbx.files.read("/home/user/notes.txt")}`);

  await sbx.runCode("total = sum(range(101))");
  const exec = await sbx.runCode("total * 2");
  console.log(`runCode result: ${exec.text}`);
} finally {
  await sbx.kill();
  console.log("Sandbox killed");
}
```

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["e2b==2.68.0", "e2b-code-interpreter==2.11.15"]
# ///
# Unchanged E2B code. Only the environment differs: E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
from e2b_code_interpreter import Sandbox

with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    cmd = sbx.commands.run('echo "Hello from $(uname -s)"')
    print(cmd.stdout.strip())

    sbx.files.write("/home/user/notes.txt", "written with files.write")
    print(f"File says: {sbx.files.read('/home/user/notes.txt')}")

    sbx.run_code("total = sum(range(101))")
    execution = sbx.run_code("total * 2")
    print(f"runCode result: {execution.text}")
print("Sandbox killed")
```

</details>

## What you'll see

```text
Sandbox 1c9gwk2ju2n7gn1kwmvjcdnf is ready
Hello from Linux
File says: written with files.write
runCode result: 10100
Sandbox killed
```

## How it works

- Set `E2B_API_KEY` to your BlinkVM sandbox key and `E2B_DOMAIN=blinkvm.dev`. The E2B SDK then sends every call to BlinkVM; the code does not change.
- `Sandbox.create` starts the `code-interpreter-v1` template; `commands.run`, `files.write`, `files.read`, `runCode` (Python: `run_code`) and `kill` work as they do on E2B, and the kernel keeps `total` between cells.
- Pinned here: `e2b` 2.68.0 and `@e2b/code-interpreter` 2.9.1 (TypeScript), `e2b` 2.68.0 and `e2b-code-interpreter` 2.11.15 (Python).
- Older SDKs: `e2b` Python 2.25.0–2.45.x and JavaScript 2.27.0–2.45.x reject a BlinkVM key before sending anything (set `E2B_VALIDATE_API_KEY=false` on Python 2.30–2.45; upgrade otherwise). Python `e2b-code-interpreter` 2.4.0 and older get 403 from `run_code`; use 2.4.1 or later.

## Next steps

- [Keep your framework's E2B integration and run it on BlinkVM](../framework-e2b-integrations/)
- [Migrate from E2B: what is the same and what differs](https://blinkvm.dev/docs/migrate/e2b/)
- [Run code in a cloud sandbox with the BlinkVM SDK](../../01-start-here/hello-sandbox/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run your existing E2B code on BlinkVM by changing two settings" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   Then: export E2B_API_KEY=$BLINK_SANDBOX_API_KEY
   Then: export E2B_DOMAIN=blinkvm.dev
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/11-migrate/from-e2b/typescript
3. npm install && node index.ts
4. Done when: it prints `Hello from Linux`, the file it wrote, `runCode result: 10100` and `Sandbox killed`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
