# Keep files across sandboxes with a volume

Write a checkpoint to a 1 GiB volume, delete the writer and read the same file from a fresh sandbox.

**Done when:** the reader prints `epoch=12` from `/data/checkpoint.txt` after the writer is gone, then the program deletes the volume.

![Sandbox sbx_63jtilbiq4ne wrote epoch=12 to a volume and was deleted; sandbox sbx_l2tzvgy352ui read epoch=12 from /data/checkpoint.txt on the same volume, vol-51dd2a59ef44](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 35 s | under $0.002 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/08-persistence/volumes
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 35 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 35 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Keep files across sandboxes with a volume" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/08-persistence/volumes/typescript
   3. npm install && node index.ts
   4. Done when: the reader prints `epoch=12` from `/data/checkpoint.txt` after the writer is gone, then the program deletes the volume.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxClient, SandboxError } from "@blinkdotnew/blinkvm";

const client = new SandboxClient();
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

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Writer sandbox sbx_63jtilbiq4ne
Wrote epoch=12
Writer deleted
Reader sandbox sbx_l2tzvgy352ui
Read /data/checkpoint.txt: epoch=12
Volume vol-51dd2a59ef44 deleted
```

## How it works

- `SandboxClient` creates a named volume. `volumeMounts` (Python `volume_mounts`) maps `/data` to that name in each `Sandbox.create` call.
- `files.write` saves the checkpoint on the volume. After the writer closes, the reader mounts the volume and calls `files.read` on the same path.
- One sandbox can mount the volume at a time. If it is still detaching, retry `volume_in_use` after five seconds.

<details><summary>More details</summary>

- `volumes.delete` (Python `delete_volume`) removes the volume after the reader closes. Keep it to share the file with a later run.

</details>

## Next steps

- [Snapshot a sandbox and fork it into independent copies](../snapshot-and-fork/)
- [Pause a sandbox and resume it later](../pause-resume/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
