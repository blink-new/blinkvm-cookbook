# Run RL rollouts in parallel sandboxes from one warm snapshot

Warm one sandbox with your grader's tools, snapshot it, start one sandbox per rollout from the snapshot, score each candidate with pytest, and get throughput and cost.

**Done when:** it prints `Rollouts: 24 finished, 0 failed` and `Mean reward: 0.4375`, then the throughput, start p50 and sandbox cost.

![Step chart of rollouts finished over time: 24 rollouts, 8 sandboxes at a time, all finished in about 10 seconds](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 20 s | under $0.004 | Python, TypeScript | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/07-rl-and-evals/parallel-rollouts
   ```

3. Run any variant:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 matplotlib==3.11.2 && python main.py`
   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "matplotlib==3.11.2"]
# ///
import asyncio
import os
import re
import statistics
import time

import matplotlib.pyplot as plt
from blinkvm import AsyncSandbox, CommandExitException

ROLLOUTS = int(os.environ.get("ROLLOUTS", "24"))
CONCURRENCY = int(os.environ.get("CONCURRENCY", "8"))
USD_PER_SECOND = 2 * 0.000006 + 2 * 0.000002  # list price of the default 2 vCPU, 2 GiB sandbox

TESTS = """from solution import median
def test_odd(): assert median([3, 1, 2]) == 2
def test_one(): assert median([5]) == 5
def test_even(): assert median([4, 1, 3, 2]) == 2.5
def test_pair(): assert median([1, 3]) == 2
"""
# Stand-ins for what a policy samples: a correct answer and three flawed ones. Rollout i tries candidate i % 4.
CANDIDATES = [
    "def median(xs):\n    s = sorted(xs)\n    m = len(s) // 2\n    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2\n",
    "def median(xs):\n    return sorted(xs)[len(xs) // 2]\n",
    "def median(xs):\n    return xs[len(xs) // 2]\n",
    "def median(xs) return 0\n",
]


async def main():
    started = time.perf_counter()
    # Warm once: install the grader's tools and the tests, then save it all as a snapshot.
    async with await AsyncSandbox.create(timeout=300) as warm:
        await warm.commands.run("python3 -m venv ~/venv && ~/venv/bin/pip install -q pytest==9.2.0 && mkdir -p ~/task", timeout=120)
        await warm.files.write("/home/user/task/test_solution.py", TESTS)
        snapshot = (await warm.create_snapshot()).snapshot_id
        print(f"Warm sandbox {warm.sandbox_id} saved as a snapshot in {time.perf_counter() - started:.1f} s")
    sandbox_seconds = time.perf_counter() - started

    start_ms, rewards, finished, failed = [], [], [], []
    queue = iter(range(ROLLOUTS))
    begin = time.perf_counter()

    async def rollout(i):
        nonlocal sandbox_seconds
        t0 = time.perf_counter()
        sbx = await AsyncSandbox.create(snapshot=snapshot, timeout=120)
        start_ms.append((time.perf_counter() - t0) * 1000)
        try:
            await sbx.files.write("/home/user/task/solution.py", CANDIDATES[i % len(CANDIDATES)])
            try:
                out = (await sbx.commands.run("cd ~/task && ~/venv/bin/python -m pytest -q -p no:cacheprovider", timeout=60)).stdout
            except CommandExitException as e:
                out = e.stdout  # some tests failed: still a score
            passed = re.search(r"(\d+) passed", out)
            rewards.append((int(passed.group(1)) if passed else 0) / 4)
            finished.append(time.perf_counter() - begin)
        finally:
            await sbx.kill()
            sandbox_seconds += time.perf_counter() - t0

    async def worker():
        # After any failure no worker takes a new rollout; the ones running finish and clean up.
        for i in queue:
            if failed:
                return
            try:
                await rollout(i)
            except Exception as e:
                failed.append(f"rollout {i}: {e}")

    try:
        await asyncio.gather(*(worker() for _ in range(CONCURRENCY)))
    finally:
        # Every worker has deleted its sandbox by now, so nothing still starts from the snapshot.
        await AsyncSandbox.delete_snapshot(snapshot)  # drop this line to keep the snapshot for the next run
    wall = time.perf_counter() - begin

    print(f"Rollouts: {len(rewards)} finished, {len(failed)} failed, in {wall:.1f} s "
          f"({len(rewards) / wall:.1f} rollouts/s, {CONCURRENCY} at a time)")
    for f in failed:
        print(f"Stopped after a failure: {f}")
    if not rewards:
        print(f"Sandbox cost: ${sandbox_seconds * USD_PER_SECOND:.4f} for {sandbox_seconds:.0f} sandbox-seconds")
        raise SystemExit("No rollout finished, so there is nothing to score.")
    counts = {r: rewards.count(r) for r in (1.0, 0.5, 0.25, 0.0)}
    p95 = statistics.quantiles(start_ms, n=20)[18] if len(start_ms) > 1 else start_ms[0]
    print(f"Mean reward: {statistics.mean(rewards):.4f} (" + ", ".join(f"{n} scored {r}" for r, n in counts.items()) + ")")
    print(f"Start from snapshot p50: {statistics.median(start_ms):.0f} ms, p95: {p95:.0f} ms")
    print(f"Sandbox cost: ${sandbox_seconds * USD_PER_SECOND:.4f} for {sandbox_seconds:.0f} sandbox-seconds")

    plt.figure(figsize=(8, 4.5), dpi=150)
    plt.step(sorted(finished), range(1, len(finished) + 1), where="post", color="#2563eb")
    plt.xlabel("Seconds since the first rollout started")
    plt.ylabel("Rollouts finished")
    plt.title(f"{len(rewards)} rollouts, {CONCURRENCY} sandboxes at a time")
    plt.grid(alpha=0.3)
    plt.tight_layout()
    plt.savefig("rollouts.png")
    print("Saved rollouts.png")
    if failed:
        unstarted = ROLLOUTS - len(rewards) - len(failed)
        raise SystemExit(f"{len(failed)} rollout(s) failed and {unstarted} never started; everything is cleaned up.")


asyncio.run(main())
```

<details>
<summary><b>TypeScript</b>: <code>typescript/index.ts</code></summary>

```ts
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

const ROLLOUTS = Number(process.env.ROLLOUTS ?? 24);
const CONCURRENCY = Number(process.env.CONCURRENCY ?? 8);
const USD_PER_SECOND = 2 * 0.000006 + 2 * 0.000002; // list price of the default 2 vCPU, 2 GiB sandbox

const TESTS = `from solution import median
def test_odd(): assert median([3, 1, 2]) == 2
def test_one(): assert median([5]) == 5
def test_even(): assert median([4, 1, 3, 2]) == 2.5
def test_pair(): assert median([1, 3]) == 2
`;
// Stand-ins for what a policy samples: a correct answer and three flawed ones. Rollout i tries candidate i % 4.
const CANDIDATES = [
  "def median(xs):\n    s = sorted(xs)\n    m = len(s) // 2\n    return s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2\n",
  "def median(xs):\n    return sorted(xs)[len(xs) // 2]\n",
  "def median(xs):\n    return xs[len(xs) // 2]\n",
  "def median(xs) return 0\n",
];

const started = performance.now();
// Warm once: install the grader's tools and the tests, then save it all as a snapshot.
const warm = await Sandbox.create({ timeoutMs: 5 * 60_000 });
let snapshot: string;
try {
  await warm.commands.run("python3 -m venv ~/venv && ~/venv/bin/pip install -q pytest==9.2.0 && mkdir -p ~/task", { timeoutMs: 120_000 });
  await warm.files.write("/home/user/task/test_solution.py", TESTS);
  snapshot = (await warm.createSnapshot()).snapshotId;
  console.log(`Warm sandbox ${warm.sandboxId} saved as a snapshot in ${((performance.now() - started) / 1000).toFixed(1)} s`);
} finally {
  await warm.kill();
}
let sandboxSeconds = (performance.now() - started) / 1000;

const startMs: number[] = [];
const rewards: number[] = [];
const failed: string[] = [];
const rollout = async (i: number) => {
  const t0 = performance.now();
  const sbx = await Sandbox.create({ snapshot, timeoutMs: 120_000 });
  startMs.push(performance.now() - t0);
  try {
    await sbx.files.write("/home/user/task/solution.py", CANDIDATES[i % CANDIDATES.length]);
    let out: string;
    try {
      out = (await sbx.commands.run("cd ~/task && ~/venv/bin/python -m pytest -q -p no:cacheprovider", { timeoutMs: 60_000 })).stdout;
    } catch (e) {
      if (!(e instanceof CommandExitError)) throw e;
      out = e.stdout; // some tests failed: still a score
    }
    rewards.push(Number(out.match(/(\d+) passed/)?.[1] ?? 0) / 4);
  } finally {
    await sbx.kill();
    sandboxSeconds += (performance.now() - t0) / 1000;
  }
};

const begin = performance.now();
let next = 0;
// After any failure no worker takes a new rollout; the ones running finish and clean up. Workers never throw, so
// Promise.all waits for every one of them.
const worker = async () => {
  while (next < ROLLOUTS && !failed.length) {
    const i = next++;
    try {
      await rollout(i);
    } catch (e) {
      failed.push(`rollout ${i}: ${(e as Error).message}`);
    }
  }
};
try {
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
} finally {
  // Every worker has deleted its sandbox by now, so nothing still starts from the snapshot.
  await Sandbox.deleteSnapshot(snapshot); // drop this line to keep the snapshot for the next run
}
const wall = (performance.now() - begin) / 1000;

console.log(
  `Rollouts: ${rewards.length} finished, ${failed.length} failed, in ${wall.toFixed(1)} s ` +
    `(${(rewards.length / wall).toFixed(1)} rollouts/s, ${CONCURRENCY} at a time)`,
);
for (const f of failed) console.log(`Stopped after a failure: ${f}`);
const cost = `Sandbox cost: $${(sandboxSeconds * USD_PER_SECOND).toFixed(4)} for ${sandboxSeconds.toFixed(0)} sandbox-seconds`;
if (!rewards.length) {
  console.log(cost);
  console.error("No rollout finished, so there is nothing to score.");
  process.exit(1);
}
const sorted = [...startMs].sort((a, b) => a - b);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const mean = rewards.reduce((a, b) => a + b, 0) / rewards.length;
const counts = ["1.0", "0.5", "0.25", "0.0"].map((r) => `${rewards.filter((x) => x === Number(r)).length} scored ${r}`);
console.log(`Mean reward: ${mean.toFixed(4)} (${counts.join(", ")})`);
console.log(`Start from snapshot p50: ${pct(50).toFixed(0)} ms, p95: ${pct(95).toFixed(0)} ms`);
console.log(cost);
if (failed.length) {
  const unstarted = ROLLOUTS - rewards.length - failed.length;
  console.error(`${failed.length} rollout(s) failed and ${unstarted} never started; everything is cleaned up.`);
  process.exit(1);
}
```

</details>

## What you'll see

```text
Warm sandbox h-685c32e59929-3e4c8546b5da4e19 saved as a snapshot in 8.9 s
Rollouts: 24 finished, 0 failed, in 11.2 s (2.2 rollouts/s, 8 at a time)
Mean reward: 0.4375 (6 scored 1.0, 6 scored 0.5, 6 scored 0.25, 6 scored 0.0)
Start from snapshot p50: 1442 ms, p95: 1944 ms
Sandbox cost: $0.0014 for 86 sandbox-seconds
Saved rollouts.png
```

## How it works

- One sandbox installs pytest in a virtualenv and gets the tests, then `create_snapshot()` (TypeScript: `createSnapshot()`) saves its files and memory. That setup runs once, and the warm sandbox is deleted.
- Each rollout calls `AsyncSandbox.create` (TypeScript: `Sandbox.create`) with `snapshot` set, writes its candidate with `files.write`, runs pytest with `commands.run`, and kills the sandbox. The reward is the share of the 4 tests that pass. The snapshot is deleted at the end.
- `ROLLOUTS` and `CONCURRENCY` set the run size: 24 rollouts, 8 at a time, unless you set them. For 1,000 rollouts, 100 at a time: `ROLLOUTS=1000 CONCURRENCY=100 uv run main.py` (your team's sandbox limit must allow 100 running at once).
- After any failure no new rollout starts; the running ones finish and delete their sandboxes before the snapshot is deleted, and the run exits non-zero with the failure count. Cost counts each sandbox from its create call to its kill, at the 2 vCPU, 2 GiB list price. The Python version also saves `rollouts.png`.

## Next steps

- [Score model-written Python with unit tests as a TRL GRPO reward](../unit-test-rewards/)
- [Snapshot a sandbox and fork it into independent copies](../../08-persistence/snapshot-and-fork/)
- [Pricing and sandbox limits](https://blinkvm.dev/docs/billing/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run RL rollouts in parallel sandboxes from one warm snapshot" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/07-rl-and-evals/parallel-rollouts/python
3. uv run main.py
4. Done when: it prints `Rollouts: 24 finished, 0 failed` and `Mean reward: 0.4375`, then the throughput, start p50 and sandbox cost.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
