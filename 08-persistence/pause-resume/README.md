# Pause a sandbox and resume it later with memory intact

Keep a Python counter in memory through a manual pause and a timeout, then reconnect to the same process each time.

**Done when:** the same Python process prints `40`, `41` and `42` across two pauses.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 35 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/08-persistence/pause-resume
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

const sbx = await Sandbox.create("code-interpreter-v1", {
  timeoutMs: 5 * 60_000,
  lifecycle: { onTimeout: "pause" },
});
const id = sbx.sandboxId;
console.log(`Sandbox ${id} is ready`);

async function cell(box: Sandbox, code: string, label: string) {
  const run = await box.runCode(code + "\nprint(os.getpid(), counter)");
  if (run.error) throw new Error(run.error.value);
  const [pid, counter] = run.logs.stdout.join("").trim().split(" ");
  console.log(`${label} (PID ${pid}): counter = ${counter}`);
  return pid;
}

try {
  const pid = await cell(sbx, "import os\ncounter = 40", "Before pause");
  const deadline = Date.now() + 120_000;
  while (true) {
    try {
      await sbx.pause();
      break;
    } catch (e) {
      // A slow save continues in the background. Retry on the same handle.
      if (!(e instanceof SandboxError) || e.status !== 503 ||
          e.code !== "pause_not_stored" || Date.now() >= deadline) throw e;
      await sleep(2000);
    }
  }
  const resumed = await Sandbox.connect(id, { timeoutMs: 5 * 60_000 });
  const next = await cell(resumed, "counter += 1", "After reconnect");
  if (next !== pid) throw new Error("Python process changed");

  await resumed.setTimeout(30_000);
  await sleep(30_000);
  const limit = Date.now() + 90_000;
  while ((await resumed.getInfo()).status !== "paused") {
    if (Date.now() >= limit) throw new Error("Timed out waiting for auto-pause");
    await sleep(2000);
  }
  console.log("After timeout: paused");
  const again = await Sandbox.connect(id, { timeoutMs: 5 * 60_000 });
  const last = await cell(again, "counter += 1", "After second reconnect");
  if (last !== pid) throw new Error("Python process changed");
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
import time

from blinkvm import Sandbox, SandboxError


def cell(box, code, label):
    run = box.run_code(code + "\nprint(os.getpid(), counter)")
    if run.error:
        raise RuntimeError(run.error.value)
    pid, counter = "".join(run.logs.stdout).split()
    print(f"{label} (PID {pid}): counter = {counter}")
    return pid


with Sandbox.create("code-interpreter-v1", timeout=300, lifecycle={"on_timeout": "pause"}) as sbx:
    sandbox_id = sbx.sandbox_id
    print(f"Sandbox {sandbox_id} is ready")
    pid = cell(sbx, "import os\ncounter = 40", "Before pause")
    deadline = time.monotonic() + 120
    while True:
        try:
            sbx.pause()
            break
        except SandboxError as e:
            # A slow save continues in the background. Retry on the same handle.
            if e.status != 503 or "pause_not_stored" not in f"{e.code} {e}" or time.monotonic() >= deadline:
                raise
            time.sleep(2)

    resumed = Sandbox.connect(sandbox_id, timeout=300)
    if cell(resumed, "counter += 1", "After reconnect") != pid:
        raise RuntimeError("Python process changed")

    resumed.set_timeout(30)
    time.sleep(30)
    limit = time.monotonic() + 90
    while resumed.get_info().status != "paused":
        if time.monotonic() >= limit:
            raise TimeoutError("Timed out waiting for auto-pause")
        time.sleep(2)
    print("After timeout: paused")
    again = Sandbox.connect(sandbox_id, timeout=300)
    if cell(again, "counter += 1", "After second reconnect") != pid:
        raise RuntimeError("Python process changed")
```

</details>

## What you'll see

```text
Sandbox h-a249d984c2f5-c9d76a157822e02a is ready
Before pause (PID 659): counter = 40
After reconnect (PID 659): counter = 41
After timeout: paused
After second reconnect (PID 659): counter = 42
```

## How it works

- `runCode` (Python `run_code`) starts a Python kernel. Each call reads its process ID and updates a variable in memory.
- `pause()` saves memory and disk. If storage is still catching up, retry `pause_not_stored` on the same handle every two seconds for up to two minutes.
- `Sandbox.connect(id)` resumes the sandbox. A second pause happens automatically because `lifecycle` sets `onTimeout` (Python `on_timeout`) to `pause` and we shorten the remaining lifetime to 30 seconds.
- `getInfo()` (Python `get_info()`) checks for `paused` without waking the sandbox. Reconnecting lets the kernel increment the counter again.

## Next steps

- [Snapshot a sandbox and fork it into independent copies](../snapshot-and-fork/)
- [Pause, resume and timeouts](https://blinkvm.dev/docs/sandboxes/pause-resume/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Pause a sandbox and resume it later with memory intact" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/08-persistence/pause-resume/typescript
3. npm install && node index.ts
4. Done when: the same Python process prints `40`, `41` and `42` across two pauses.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
