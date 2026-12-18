# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "matplotlib==3.11.2"]
# ///
import asyncio
import os
import random
import re
import statistics
import time
import uuid

import matplotlib.pyplot as plt
from blinkvm import AsyncSandbox, CommandExitException, RateLimitException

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


def reward(exit_code, stdout):
    """A reward only from a real pytest outcome: all 4 tests ran (exit 0 or 1), or the candidate's own file failed to
    import (exit 2, a collection error in solution.py). Anything else is the grader failing, not a score of zero."""
    lines = stdout.strip().splitlines()
    last = lines[-1] if lines else ""
    count = lambda word: int(m.group(1)) if (m := re.search(rf"(\d+) {word}", last)) else 0  # noqa: E731
    if exit_code in (0, 1) and "error" not in last and count("passed") + count("failed") == 4:
        return count("passed") / 4
    # A candidate that doesn't parse: pytest's traceback points at the candidate's own file and ends in a SyntaxError.
    # A missing module or a broken test file is the grader failing, not the candidate.
    candidate_syntax_error = (
        re.search(r'^E\s+File "/home/user/task/solution\.py", line \d+$', stdout, re.M)
        and re.search(r"^E\s+SyntaxError: ", stdout, re.M)
        and not re.search(r"ModuleNotFoundError|ImportError", stdout)
    )
    if exit_code == 2 and "1 error during collection" in stdout and candidate_syntax_error:
        return 0.0
    raise RuntimeError(f"the grader failed: exit {exit_code}, " + (f'"{last}"' if last else "no pytest summary"))


rate_limit_waits = 0


async def paced(call):
    """Your team's API request rate refills every second. A 429 `rate_limited` answer means the call did nothing and
    may run after its Retry-After, so wait that long and try again. Any other answer, a cap included, stops the run."""
    global rate_limit_waits
    for attempt in range(60):
        try:
            return await call()
        except RateLimitException as e:
            if e.code != "rate_limited" or attempt == 59:
                raise
            rate_limit_waits += 1
            await asyncio.sleep((e.retry_after or 1) * (1 + random.random()))


async def main():
    started = time.perf_counter()
    start_ms, rewards, finished, failed, left_behind = [], [], [], [], []  # left_behind: deletes not confirmed
    assigned, sandbox_seconds, wall, snapshot, stopping = 0, 0.0, 0.0, None, False

    async def kill(sbx):
        try:
            await paced(sbx.kill)
        except Exception as e:
            left_behind.append(f"sandbox {sbx.sandbox_id} ({e})")

    async def rollout(i):
        nonlocal sandbox_seconds, stopping
        # One key for every try of this create: if a try's answer was lost after the sandbox was made, the next try
        # gets that same sandbox back instead of making a second one.
        key = str(uuid.uuid4())

        async def create():
            t = time.perf_counter()  # this call only: earlier rate-limited tries are waits, not start time
            sbx = await AsyncSandbox.create(snapshot=snapshot, timeout=120, idempotency_key=key)
            start_ms.append((time.perf_counter() - t) * 1000)
            return sbx

        sbx = await paced(create)
        t0 = time.perf_counter()  # sandbox time runs from the create's answer to the delete's answer
        try:
            await sbx.files.write("/home/user/task/solution.py", CANDIDATES[i % len(CANDIDATES)])
            try:
                run = await sbx.commands.run("cd ~/task && ~/venv/bin/python -m pytest -q -p no:cacheprovider", timeout=60)
                exit_code, stdout = 0, run.stdout
            except CommandExitException as e:
                exit_code, stdout = e.exit_code, e.stdout
            rewards.append(reward(exit_code, stdout))
            finished.append(time.perf_counter() - begin)
        except BaseException:
            stopping = True  # no new rollout starts from here, even while this one's delete still waits out a 429
            raise
        finally:
            await kill(sbx)
            sandbox_seconds += time.perf_counter() - t0

    async def worker():
        # After any failure no worker takes a new rollout; the ones running finish and clean up.
        nonlocal assigned
        while assigned < ROLLOUTS and not stopping and not failed and not left_behind:
            i, assigned = assigned, assigned + 1
            try:
                await rollout(i)
            except Exception as e:
                failed.append(f"rollout {i}: {e}")

    try:
        # Warm once: install the grader's tools and the tests, then save it all as a snapshot.
        warm = await AsyncSandbox.create(timeout=300)
        warm_t0 = time.perf_counter()  # sandbox time runs from the create's answer, as for every rollout
        try:
            await warm.commands.run("python3 -m venv ~/venv && ~/venv/bin/pip install -q pytest==9.2.0 && mkdir -p ~/task", timeout=120)
            await warm.files.write("/home/user/task/test_solution.py", TESTS)
            snapshot = (await warm.create_snapshot()).snapshot_id  # from here on, the outer finally deletes it
            print(f"Warm sandbox {warm.sandbox_id} saved as a snapshot in {time.perf_counter() - started:.1f} s")
        finally:
            await kill(warm)
            sandbox_seconds += time.perf_counter() - warm_t0
        begin = time.perf_counter()
        # Workers never raise, so gather waits for every one of them before the snapshot is deleted.
        await asyncio.gather(*(worker() for _ in range(CONCURRENCY)))
        wall = time.perf_counter() - begin
    except Exception as e:
        failed.append(f"setup: {e}")
    finally:
        if snapshot:  # drop this delete to keep the snapshot for the next run
            try:
                await AsyncSandbox.delete_snapshot(snapshot)
            except Exception as e:
                left_behind.append(f"snapshot {snapshot} ({e})")

    print(f"Rollouts: {len(rewards)} finished, {len(failed)} failed, in {wall:.1f} s "
          f"({len(rewards) / (wall or 1):.1f} rollouts/s, {CONCURRENCY} at a time)")
    if rewards:
        counts = {r: rewards.count(r) for r in (1.0, 0.5, 0.25, 0.0)}
        p95 = statistics.quantiles(start_ms, n=20)[18] if len(start_ms) > 1 else start_ms[0]
        print(f"Mean reward: {statistics.mean(rewards):.4f} (" + ", ".join(f"{n} scored {r}" for r, n in counts.items()) + ")")
        print(f"Start from snapshot p50: {statistics.median(start_ms):.0f} ms, p95: {p95:.0f} ms")
    if rate_limit_waits:
        print(f"Waited out {rate_limit_waits} rate-limit answers (429 rate_limited) for their Retry-After")
    print(f"Sandbox cost: ${sandbox_seconds * USD_PER_SECOND:.4f} for {sandbox_seconds:.0f} sandbox-seconds")
    for f in failed:
        print(f"Failed: {f}")
    for item in left_behind:
        print(f"Not deleted, delete it yourself: {item}")

    if finished:
        plt.figure(figsize=(8, 4.5), dpi=150)
        plt.step(sorted(finished), range(1, len(finished) + 1), where="post", color="#2563eb")
        plt.xlabel("Seconds since the first rollout started")
        plt.ylabel("Rollouts finished")
        plt.title(f"{len(rewards)} rollouts, {CONCURRENCY} sandboxes at a time")
        plt.grid(alpha=0.3)
        plt.tight_layout()
        plt.savefig("rollouts.png")
        print("Saved rollouts.png")
    if failed or left_behind or len(rewards) < ROLLOUTS:
        raise SystemExit(f"{len(failed)} rollout(s) failed, {ROLLOUTS - assigned} never started, "
                         f"{len(left_behind)} resource(s) not deleted.")


asyncio.run(main())
