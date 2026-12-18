# Open a live terminal in a sandbox and drive it from code

Send commands to one shell, stream its replies and check the working directory and terminal size from inside the sandbox.

**Done when:** the shell prints `/home/user`, then `/home/user/session` and a new size of `40 120` before exiting with code 0.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 1 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/live-terminal
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const ready = Promise.withResolvers<void>();
  const decoder = new TextDecoder();
  const shell = await sbx.pty.create({
    rows: 24,
    cols: 80,
    cwd: "/home/user",
    cmd: "stty -echo; printf 'Initial size: '; stty size; exec env PS1='' sh -i",
    timeoutMs: 30_000,
    onData(bytes) {
      const text = decoder.decode(bytes, { stream: true }).replaceAll("\r", "");
      process.stdout.write(text);
      if (text.includes("\n")) ready.resolve();
    },
  });

  // Wait for the shell to report the original size before changing it.
  await Promise.race([ready.promise, shell.wait()]);
  await sbx.pty.write(shell.pid, "printf 'Started in: '; pwd\n");
  await sbx.pty.write(shell.pid, "mkdir session && cd session\n");
  await sbx.pty.resize(shell.pid, { rows: 40, cols: 120 });
  await sbx.pty.write(shell.pid, "printf 'Now in: '; pwd\n");
  await sbx.pty.write(shell.pid, "printf 'New size: '; stty size\n");
  await sbx.pty.write(shell.pid, "exit\n");

  const result = await shell.wait();
  console.log(`Shell exited with code ${result.exitCode}`);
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
from threading import Event

from blinkvm import PtySize, Sandbox

ready = Event()


def on_data(chunk):
    sys.stdout.buffer.write(chunk.replace(b"\r", b""))
    sys.stdout.buffer.flush()
    if b"\n" in chunk:
        ready.set()


with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready", flush=True)
    shell = sbx.pty.create(
        PtySize(rows=24, cols=80),
        cwd="/home/user",
        cmd="stty -echo; printf 'Initial size: '; stty size; exec env PS1='' sh -i",
        timeout=30,
        on_data=on_data,
    )

    # Wait for the shell to report the original size before changing it.
    if not ready.wait(timeout=15):
        raise TimeoutError("The shell did not report its size")
    sbx.pty.write(shell.pid, "printf 'Started in: '; pwd\n")
    sbx.pty.write(shell.pid, "mkdir session && cd session\n")
    sbx.pty.resize(shell.pid, PtySize(rows=40, cols=120))
    sbx.pty.write(shell.pid, "printf 'Now in: '; pwd\n")
    sbx.pty.write(shell.pid, "printf 'New size: '; stty size\n")
    sbx.pty.write(shell.pid, "exit\n")

    result = shell.wait()
    print(f"Shell exited with code {result.exit_code}")
```

</details>

## What you'll see

```text
Sandbox h-fe73c71d4011-d9632c336dac1554 is ready
Initial size: 24 80
Started in: /home/user
Now in: /home/user/session
New size: 40 120
Shell exited with code 0
```

## How it works

- `pty.create` opens an interactive shell with 24 rows and 80 columns. `stty -echo` keeps the terminal from printing each command back to you.
- `onData` (Python `on_data`) receives bytes as the shell writes them. Wait for the initial size to arrive before resizing, since one line can span several callbacks.
- `pty.write` sends each line to the same shell. A later `pwd` shows the directory selected by the earlier `cd`.
- `pty.resize` changes the dimensions. `stty size` prints rows first, then columns. Send `exit` and call `wait()` to get the shell’s exit code.

## Next steps

- [Run a local project's tests and stream the output](../run-local-project/)
- [Pause a sandbox and resume it later with memory intact](../../08-persistence/pause-resume/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Open a live terminal in a sandbox and drive it from code" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/01-start-here/live-terminal/typescript
3. npm install && node index.ts
4. Done when: the shell prints `/home/user`, then `/home/user/session` and a new size of `40 120` before exiting with code 0.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
