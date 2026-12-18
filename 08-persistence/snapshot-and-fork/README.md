# Snapshot a sandbox and fork it into independent copies

Save a file in a snapshot, try two different edits in live forks and recover the original file after the source changes.

**Done when:** the forks read back `blue` and `green`, the source stays at `draft` until you revise it, and restoring the snapshot brings back `draft`.

![A source sandbox holding draft was saved as snapshot snap-d11347e122574573bf12 and forked twice. Fork A changed it to blue, fork B to green, the source to revised, and a sandbox restored from the snapshot still reads draft](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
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

3. Run the TypeScript variant (Node 22.18 or later, runs in about 10 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 10 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Snapshot a sandbox and fork it into independent copies" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/08-persistence/snapshot-and-fork/typescript
   3. npm install && node index.ts
   4. Done when: the forks read back `blue` and `green`, the source stays at `draft` until you revise it, and restoring the snapshot brings back `draft`.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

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
Source sandbox h-fe73c71d4011-7355078f936b8c42
Snapshot snap-d11347e122574573bf12 saved
Fork A sandbox h-fe73c71d4011-0ca8c3ed27a2c844
Fork A starts with draft
Fork B sandbox h-fe73c71d4011-81416b9519773a7f
Fork B starts with draft
After edits: A = blue, B = green, source = draft
Source now reads revised
Restored sandbox h-fe73c71d4011-3c7c3a0ee78859be
Restored snapshot reads draft
```

## How it works

- `createSnapshot()` (Python `create_snapshot()`) saves a named copy. Keep the snapshot ID to restore it later.
- `fork()` makes a running copy of the current sandbox. Each call returns a list, with an error in place of any fork that failed.
- Both forks write to the same path. Reading all three files after both writes shows that each sandbox has its own copy.

<details><summary>More details</summary>

- `Sandbox.create` with `snapshot` recovers the saved file even after the source changes. The recipe deletes the snapshot after the restore.

</details>

## Next steps

- [Keep files across sandboxes with a volume](../volumes/)
- [Pause a sandbox and resume it later with memory intact](../pause-resume/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
