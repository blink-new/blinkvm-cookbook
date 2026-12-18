import { CommandExitError, RateLimitError, Sandbox } from "@blinkdotnew/blinkvm";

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

// A reward only from a real pytest outcome: all 4 tests ran (exit 0 or 1), or the candidate's own file failed to
// import (exit 2, a collection error in solution.py). Anything else is the grader failing, not a score of zero.
function reward(exitCode: number, stdout: string): number {
  const last = stdout.trim().split("\n").at(-1) ?? "";
  const count = (word: string) => Number(last.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
  if ((exitCode === 0 || exitCode === 1) && !/error/.test(last) && count("passed") + count("failed") === 4)
    return count("passed") / 4;
  // A candidate that doesn't parse: pytest's traceback points at the candidate's own file and ends in a SyntaxError.
  // A missing module or a broken test file is the grader failing, not the candidate.
  const candidateSyntaxError =
    /^E\s+File "\/home\/user\/task\/solution\.py", line \d+$/m.test(stdout) && /^E\s+SyntaxError: /m.test(stdout) && !/ModuleNotFoundError|ImportError/.test(stdout);
  if (exitCode === 2 && stdout.includes("1 error during collection") && candidateSyntaxError) return 0;
  throw new Error(`the grader failed: exit ${exitCode}, ${last ? `"${last}"` : "no pytest summary"}`);
}

let rateLimitWaits = 0;
// Your team's API request rate refills every second. A 429 `rate_limited` answer means the call did nothing and may run
// after its Retry-After, so wait that long and try again. Any other answer, a cap included, stops the run.
async function paced<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof RateLimitError) || e.code !== "rate_limited" || attempt === 59) throw e;
      rateLimitWaits++;
      await new Promise((resolve) => setTimeout(resolve, (e.retryAfter ?? 1) * 1000 * (1 + Math.random())));
    }
  }
}

const started = performance.now();
const startMs: number[] = [];
const rewards: number[] = [];
const failed: string[] = [];
const leftBehind: string[] = []; // anything a delete call did not confirm
let assigned = 0;
let stopping = false; // set the moment a rollout fails, before its delete has finished
let sandboxSeconds = 0;
let wall = 0;
let snapshot: string | undefined;
const kill = async (sbx: Sandbox) => {
  try {
    await paced(() => sbx.kill());
  } catch (e) {
    leftBehind.push(`sandbox ${sbx.sandboxId} (${(e as Error).message})`);
  }
};

try {
  // Warm once: install the grader's tools and the tests, then save it all as a snapshot.
  const warm = await Sandbox.create({ timeoutMs: 5 * 60_000 });
  const warmT0 = performance.now(); // sandbox time runs from the create's answer, as for every rollout
  try {
    await warm.commands.run("python3 -m venv ~/venv && ~/venv/bin/pip install -q pytest==9.2.0 && mkdir -p ~/task", { timeoutMs: 120_000 });
    await warm.files.write("/home/user/task/test_solution.py", TESTS);
    snapshot = (await warm.createSnapshot()).snapshotId; // from here on, the outer finally deletes it
    console.log(`Warm sandbox ${warm.sandboxId} saved as a snapshot in ${((performance.now() - started) / 1000).toFixed(1)} s`);
  } finally {
    await kill(warm);
    sandboxSeconds += (performance.now() - warmT0) / 1000;
  }

  const rollout = async (i: number) => {
    // One key for every try of this create: if a try's answer was lost after the sandbox was made, the next try gets
    // that same sandbox back instead of making a second one.
    const idempotencyKey = crypto.randomUUID();
    const sbx = await paced(async () => {
      const t = performance.now(); // this call only: earlier rate-limited tries are waits, not start time
      const created = await Sandbox.create({ snapshot, timeoutMs: 120_000, idempotencyKey });
      startMs.push(performance.now() - t);
      return created;
    });
    const t0 = performance.now(); // sandbox time runs from the create's answer to the delete's answer
    try {
      await sbx.files.write("/home/user/task/solution.py", CANDIDATES[i % CANDIDATES.length]);
      let exitCode = 0;
      let stdout: string;
      try {
        stdout = (await sbx.commands.run("cd ~/task && ~/venv/bin/python -m pytest -q -p no:cacheprovider", { timeoutMs: 60_000 })).stdout;
      } catch (e) {
        if (!(e instanceof CommandExitError)) throw e;
        ({ exitCode, stdout } = e);
      }
      rewards.push(reward(exitCode, stdout));
    } catch (e) {
      stopping = true; // no new rollout starts from here, even while this one's delete still waits out a 429
      throw e;
    } finally {
      await kill(sbx);
      sandboxSeconds += (performance.now() - t0) / 1000;
    }
  };

  // After any failure no worker takes a new rollout; the ones running finish and clean up. Workers never throw, so
  // Promise.all waits for every one of them before the snapshot is deleted.
  const begin = performance.now();
  const worker = async () => {
    while (assigned < ROLLOUTS && !stopping && !failed.length && !leftBehind.length) {
      const i = assigned++;
      try {
        await rollout(i);
      } catch (e) {
        failed.push(`rollout ${i}: ${(e as Error).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  wall = (performance.now() - begin) / 1000;
} catch (e) {
  failed.push(`setup: ${(e as Error).message}`);
} finally {
  // drop this delete to keep the snapshot for the next run
  if (snapshot) await Sandbox.deleteSnapshot(snapshot).catch((e) => leftBehind.push(`snapshot ${snapshot} (${e.message})`));
}

console.log(
  `Rollouts: ${rewards.length} finished, ${failed.length} failed, in ${wall.toFixed(1)} s ` +
    `(${(rewards.length / (wall || 1)).toFixed(1)} rollouts/s, ${CONCURRENCY} at a time)`,
);
if (rewards.length) {
  const sorted = [...startMs].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
  const mean = rewards.reduce((a, b) => a + b, 0) / rewards.length;
  const counts = ["1.0", "0.5", "0.25", "0.0"].map((r) => `${rewards.filter((x) => x === Number(r)).length} scored ${r}`);
  console.log(`Mean reward: ${mean.toFixed(4)} (${counts.join(", ")})`);
  console.log(`Start from snapshot p50: ${pct(50).toFixed(0)} ms, p95: ${pct(95).toFixed(0)} ms`);
}
if (rateLimitWaits) console.log(`Waited out ${rateLimitWaits} rate-limit answers (429 rate_limited) for their Retry-After`);
console.log(`Sandbox cost: $${(sandboxSeconds * USD_PER_SECOND).toFixed(4)} for ${sandboxSeconds.toFixed(0)} sandbox-seconds`);
for (const f of failed) console.log(`Failed: ${f}`);
for (const l of leftBehind) console.log(`Not deleted, delete it yourself: ${l}`);
if (failed.length || leftBehind.length || rewards.length < ROLLOUTS) {
  console.error(
    `${failed.length} rollout(s) failed, ${ROLLOUTS - assigned} never started, ${leftBehind.length} resource(s) not deleted.`,
  );
  process.exit(1);
}
