# Snapshot a sandbox and fork it into independent copies

Save a file in a snapshot, try two different edits in live forks and recover the original file after the source changes.

**Done when:** the forks read back `blue` and `green`, the source stays at `draft` until you revise it, and restoring the snapshot brings back `draft`.

![1 snapshot, 2 forks, 3 timelines. A = blue, B = green, source = draft. The snapshot still restores the original](assets/card.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/08-persistence/snapshot-and-fork
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";

const path = "/home/user/title.txt";
const timeoutMs = 5 * 60_000;

async function editForks(source: Sandbox) {
  const copies: Sandbox[] = [];
  try {
    for (const label of ["A", "B"]) {
      const [copy] = await source.fork({ timeoutMs });
      if (copy instanceof Error) throw copy;
      copies.push(copy);
      console.log(`Fork ${label} sandbox ${copy.sandboxId}`);
      console.log(`Fork ${label} starts with ${await copy.files.read(path)}`);
    }

    const [a, b] = copies;
    await a.files.write(path, "blue");
    await b.files.write(path, "green");
    const left = await a.files.read(path);
    const right = await b.files.read(path);
    console.log(`After edits: A = ${left}, B = ${right}, source = ${await source.files.read(path)}`);
  } finally {
    await Promise.all(copies.map((copy) => copy.kill()));
  }
}

const source = await Sandbox.create({ timeoutMs });
console.log(`Source sandbox ${source.sandboxId}`);
try {
  await source.files.write(path, "draft");
  const { snapshotId } = await source.createSnapshot();
  try {
    console.log(`Snapshot ${snapshotId} saved`);
    await editForks(source);

    await source.files.write(path, "revised");
    console.log(`Source now reads ${await source.files.read(path)}`);
    const restored = await Sandbox.create({ snapshot: snapshotId, timeoutMs });
    try {
      console.log(`Restored sandbox ${restored.sandboxId}`);
      console.log(`Restored snapshot reads ${await restored.files.read(path)}`);
    } finally {
      await restored.kill();
    }
  } finally {
    await Sandbox.deleteSnapshot(snapshotId);
  }
} finally {
  await source.kill();
}
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Source sandbox h-29c989dd0335-464ee5c201e594d8
Snapshot snap-b9f5732531214fa2a768 saved
Fork A sandbox h-29c989dd0335-79a51050d386ebd4
Fork A starts with draft
Fork B sandbox h-29c989dd0335-0001239e9d41597e
Fork B starts with draft
After edits: A = blue, B = green, source = draft
Source now reads revised
Restored sandbox h-29c989dd0335-39de8c5481591fc8
Restored snapshot reads draft
```

## How it works

- `createSnapshot()` (Python `create_snapshot()`) saves a named copy. Keep the snapshot ID to restore it later.
- `fork()` makes a running copy of the current sandbox. Each call returns a list, with an error in place of any fork that failed.
- Both forks write to the same path. Reading all three files after both writes shows that each sandbox has its own copy.
- `Sandbox.create` with `snapshot` recovers the saved file even after the source changes. The recipe deletes the snapshot after the restore.

## Next steps

- [Keep files across sandboxes with a volume](../volumes/)
- [Pause a sandbox and resume it later with memory intact](../pause-resume/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Snapshot a sandbox and fork it into independent copies" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/08-persistence/snapshot-and-fork/typescript
3. npm install && node index.ts
4. Done when: the forks read back `blue` and `green`, the source stays at `draft` until you revise it, and restoring the snapshot brings back `draft`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
