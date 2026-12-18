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
