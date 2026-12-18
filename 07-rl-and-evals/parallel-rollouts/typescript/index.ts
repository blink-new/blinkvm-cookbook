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
