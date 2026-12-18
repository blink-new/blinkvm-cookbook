# Keep files across sandboxes with a volume

Write a checkpoint to a 1 GiB volume, delete the writer and read the same file from a fresh sandbox.

**Done when:** the reader prints `epoch=12` from `/data/checkpoint.txt` after the writer is gone, then the program deletes the volume.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 55 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/08-persistence/volumes/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/08-persistence/volumes/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxClient, SandboxError } from "@blinkdotnew/blinkvm";

const client = new SandboxClient({ fetch });
const name = `vol-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
const path = "/data/checkpoint.txt";
const options = { volumeMounts: { "/data": name }, timeoutMs: 5 * 60_000 };

// Detaching the volume can finish a few seconds after the sandbox stops.
async function whenFree<T>(action: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 60_000;
  while (true) {
    try {
      return await action();
    } catch (e) {
      if (!(e instanceof SandboxError) || e.status !== 409 ||
          e.code !== "volume_in_use" || Date.now() >= deadline) throw e;
      await sleep(5000);
    }
  }
}

async function deleteVolume() {
  await whenFree(() => client.volumes.delete(name));
  console.log(`Volume ${name} deleted`);
}

await client.volumes.create({ name, sizeGb: 1 });
try {
  const writer = await whenFree(() => Sandbox.create(options));
  try {
    console.log(`Writer sandbox ${writer.sandboxId}`);
    await writer.files.write(path, "epoch=12", { user: "root" });
    console.log("Wrote epoch=12");
  } finally {
    await writer.kill();
  }
  console.log("Writer deleted");

  const reader = await whenFree(() => Sandbox.create(options));
  try {
    console.log(`Reader sandbox ${reader.sandboxId}`);
    console.log(`Read ${path}: ${await reader.files.read(path, { user: "root" })}`);
  } finally {
    await reader.kill();
  }
} finally {
  await deleteVolume(); // Drop this line to keep the volume.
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

from blinkvm import Sandbox, SandboxClient, SandboxError

client = SandboxClient()
name = f"vol-{uuid4().hex[:12]}"
path = "/data/checkpoint.txt"


def when_free(action):
    # Detaching the volume can finish a few seconds after the sandbox stops.
    deadline = time.monotonic() + 60
    while True:
        try:
            return action()
        except SandboxError as e:
            if e.status != 409 or "volume_in_use" not in f"{e.code} {e}" or time.monotonic() >= deadline:
                raise
            time.sleep(5)


def mount():
    return Sandbox.create(volume_mounts={"/data": name}, timeout=300)


def delete_volume():
    when_free(lambda: client.delete_volume(name))
    print(f"Volume {name} deleted")


with ExitStack() as cleanup:
    client.create_volume(name, size_gb=1)
    cleanup.callback(delete_volume)  # Drop this line to keep the volume.

    with when_free(mount) as writer:
        print(f"Writer sandbox {writer.sandbox_id}")
        writer.files.write(path, "epoch=12", user="root")
        print("Wrote epoch=12")
    print("Writer deleted")

    with when_free(mount) as reader:
        print(f"Reader sandbox {reader.sandbox_id}")
        print(f"Read {path}: {reader.files.read(path, user='root')}")
```

## What you'll see

```text
Writer sandbox sbx_hd6uiy45wcg2
Wrote epoch=12
Writer deleted
Reader sandbox sbx_kveymx4n5dh5
Read /data/checkpoint.txt: epoch=12
Volume vol-f14efd153fa8 deleted
```

## How it works

- `SandboxClient` creates a named volume. `volumeMounts` (Python `volume_mounts`) maps `/data` to that name in each `Sandbox.create` call.
- `files.write` saves the checkpoint on the volume. After the writer closes, the reader mounts the volume and calls `files.read` on the same path.
- One sandbox can mount the volume at a time. If it is still detaching, retry `volume_in_use` after five seconds.
- `volumes.delete` (Python `delete_volume`) removes the volume after the reader closes. Keep it to share the file with a later run.

## Next steps

- [Snapshot a sandbox and fork it into independent copies](../snapshot-and-fork/)
- [Pause a sandbox with memory intact](../pause-resume/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Keep files across sandboxes with a volume" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/08-persistence/volumes/typescript
3. npm install && node index.ts
4. Done when: the reader prints `epoch=12` from `/data/checkpoint.txt` after the writer is gone, then the program deletes the volume.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
