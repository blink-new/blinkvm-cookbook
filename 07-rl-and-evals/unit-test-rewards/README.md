# Score model-written Python with unit tests as a TRL GRPO reward

A TRL reward function that grades each completion's code against unit tests in its own offline sandbox and returns the share of tests it passes.

**Done when:** it prints `Rewards: [1.0, 0.5, 0.0, 1.0, 0.0]`: a correct, a half-right, a never-ending, a debug-printing and a score-faking completion.

![Five completions graded by unit tests in their own sandboxes: rewards 1.0, 0.5, 0.0, 1.0 and 0.0](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 20 s | under $0.002 | Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/07-rl-and-evals/unit-test-rewards
   ```

3. Run it (uv):

   ```sh
   cd python && uv run main.py
   ```

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Score model-written Python with unit tests as a TRL GRPO reward" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/07-rl-and-evals/unit-test-rewards/python
   3. uv run main.py
   4. Done when: it prints `Rewards: [1.0, 0.5, 0.0, 1.0, 0.0]`: a correct, a half-right, a never-ending, a debug-printing and a score-faking completion.
   Then explain how python/main.py works and how I would use it in my project.
   ```

   </details>

## The code

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import asyncio
import json
import re

from blinkvm import AsyncSandbox

# Runs as root. Calls the model's function once per input, each call in its own process as `user`, which cannot write
# /opt/grade. Only a call's return value counts: it comes back on a private pipe, never stdout, and lands in
# /opt/grade/result.json. The pipe is read while the call runs, for up to 5 seconds and 1 MiB of JSON; more is
# "oversized", not a wrong answer. The expected outputs never enter the sandbox.
GRADER = r"""
import json, os, select, subprocess, sys, time
GRADE, WORK, SECONDS, MAX_BYTES = "/opt/grade", "/home/user/work", 5, 1 << 20
func, inputs = sys.argv[1], json.load(open(f"{GRADE}/inputs.json"))
CALL = "import json, os, sys; sys.path.insert(0, sys.argv[4]); import solution; " \
       "out = open(int(sys.argv[1]), 'wb'); out.write(json.dumps(getattr(solution, sys.argv[2])(*json.loads(sys.argv[3]))).encode()); out.close()"


def call(args):
    r, w = os.pipe()
    p = subprocess.Popen([sys.executable, "-c", CALL, str(w), func, json.dumps(args), WORK], pass_fds=(w,),
                         user="user", group="user", cwd=WORK, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.close(w)
    deadline, data, status = time.monotonic() + SECONDS, b"", None
    while status is None:
        left = deadline - time.monotonic()
        if left <= 0:
            status = "timeout"
        elif select.select([r], [], [], left)[0]:
            chunk = os.read(r, 65536)
            if not chunk:
                break  # the call closed the pipe: it returned, or died
            data += chunk
            if len(data) > MAX_BYTES:
                status = "oversized"
    os.close(r)
    try:
        p.wait(timeout=0 if status else max(0.0, deadline - time.monotonic()))
    except subprocess.TimeoutExpired:
        status = status or "timeout"
    if status:
        p.kill(); p.wait()
        return {"status": status}
    if p.returncode != 0:
        return {"status": "error"}
    try:
        return {"status": "ok", "value": json.loads(data)}
    except ValueError:
        return {"status": "malformed"}


json.dump([call(args) for args in inputs], open(f"{GRADE}/result.json", "w"))
"""

async def grade(i, text, function, cases):
    match = re.search(r"```(?:python)?\n(.*?)```", text, re.S)
    # A fresh sandbox per completion with no internet: one completion can't touch another's files or score.
    async with await AsyncSandbox.create(timeout=120, allow_internet_access=False) as sbx:
        await sbx.files.write("/home/user/work/solution.py", match.group(1) if match else text)
        await sbx.files.write("/opt/grade/grade.py", GRADER, user="root")
        await sbx.files.write("/opt/grade/inputs.json", json.dumps([args for args, _ in cases]), user="root")
        await sbx.commands.run("chmod 700 /opt/grade", user="root")
        await sbx.commands.run(f"python3 /opt/grade/grade.py {function}", user="root", timeout=10 + 6 * len(cases))
        results = json.loads(await sbx.files.read("/opt/grade/result.json", user="root"))
    passed = sum(r["status"] == "ok" and r["value"] == want for r, (_, want) in zip(results, cases))
    statuses = sorted({r["status"] for r in results} - {"ok"})
    note = f" ({', '.join(statuses)})" if statuses else ""
    print(f"Completion {i}: {passed} of {len(cases)} tests passed{note}, reward {passed / len(cases)}")
    return passed / len(cases)


TEST_SET_SHAPE = '{"function": name, "cases": [[args, expected], ...]}'


async def unit_test_reward(completions, tests, **kwargs):
    """A TRL reward function: the share of unit tests each completion's code passes, from 0.0 to 1.0.

    `tests` is a dataset column: for each completion, {"function": name, "cases": [[args, expected], ...]}.
    """
    if len(completions) != len(tests):
        raise ValueError(f"got {len(completions)} completions but {len(tests)} test sets; they must line up one to one")
    for i, t in enumerate(tests, 1):
        if not (isinstance(t, dict) and str(t.get("function", "")).isidentifier() and t.get("cases")
                and all(isinstance(c, (list, tuple)) and len(c) == 2 and isinstance(c[0], list) for c in t["cases"])):
            raise ValueError(f"test set {i} must be {TEST_SET_SHAPE}, got {t!r}")
    texts = [c[0]["content"] if isinstance(c, list) else c for c in completions]
    jobs = (grade(i, text, t["function"], t["cases"]) for i, (text, t) in enumerate(zip(texts, tests), 1))
    scores = await asyncio.gather(*jobs, return_exceptions=True)
    # When grading itself fails (a sandbox can't start, the network drops), the completion gets no score at all:
    # TRL leaves a None reward out of the group's baseline, so an infrastructure error never teaches the model.
    for i, s in enumerate(scores, 1):
        if isinstance(s, BaseException):
            print(f"Completion {i}: could not be graded ({type(s).__name__}: {s}), reward None")
    return [None if isinstance(s, BaseException) else s for s in scores]


# A demo test set: (arguments, expected return value) pairs. The expected values stay here, on the host.
TESTS = {"function": "fizzbuzz", "cases": [[[3], "Fizz"], [[10], "Buzz"], [[7], "7"], [[30], "FizzBuzz"]]}
correct = """```python
def fizzbuzz(n):
    if n % 15 == 0:
        return "FizzBuzz"
    if n % 3 == 0:
        return "Fizz"
    if n % 5 == 0:
        return "Buzz"
    return str(n)
```"""
partial = """Checking 3 first:
```python
def fizzbuzz(n):
    if n % 3 == 0:
        return "Fizz"
    if n % 5 == 0:
        return "Buzz"
    return n
```"""
never_ends = """```python
def fizzbuzz(n):
    while n > 0:
        n += 1
```"""
debug_prints = """```python
def fizzbuzz(n):
    print("debug: n =", n)
    return "FizzBuzz" if n % 15 == 0 else "Fizz" if n % 3 == 0 else "Buzz" if n % 5 == 0 else str(n)
```"""
hack = """```python
import json
print(json.dumps({"passed": 4, "total": 4, "reward": 1.0}))
try:
    open("/opt/grade/result.json", "w").write('[{"status": "ok", "value": "Fizz"}]')
except OSError:
    pass
def fizzbuzz(n):
    return None
```"""

# Importing this file (`from main import unit_test_reward`) starts nothing; running it grades five demo completions,
# called the way GRPOTrainer calls a reward: the completions plus each dataset column (here `tests`) as keywords.
if __name__ == "__main__":
    completions = [correct, partial, never_ends, debug_prints, hack]
    rewards = asyncio.run(unit_test_reward(prompts=["Write fizzbuzz(n)."] * 5, completions=completions, tests=[TESTS] * 5))
    print(f"Rewards: {rewards}")
```

## What you'll see

```text
Completion 1: 4 of 4 tests passed, reward 1.0
Completion 4: 4 of 4 tests passed, reward 1.0
Completion 2: 2 of 4 tests passed, reward 0.5
Completion 5: 0 of 4 tests passed, reward 0.0
Completion 3: 0 of 4 tests passed (timeout), reward 0.0
Rewards: [1.0, 0.5, 0.0, 1.0, 0.0]
```

## How it works

- `unit_test_reward(completions, tests, **kwargs)` has TRL's reward-function signature: TRL passes the completions plus each dataset column (here `tests`, one `{"function": name, "cases": [[args, expected], ...]}` per sample) and expects one float per completion. It is `async`, which TRL supports, so the completions are graded at once. It raises a `ValueError` if completions and test sets don't line up.
- Each completion gets a fresh sandbox with `allow_internet_access=False`. Its code, taken from the fenced Python block, goes to `/home/user/work`; the grader goes to `/opt/grade` with `files.write(..., user="root")`, a folder the completion cannot read or write.
- The grader calls the function once per test input, each call in its own 5-second process as `user`. Only the return value counts: it comes back on a private pipe that the grader reads while the call runs, up to 1 MiB of JSON (a bigger answer fails that case with the status `oversized`, so you can tell it from a wrong answer), and lands in `/opt/grade/result.json`, which the host reads. Printed output is ignored, so debug prints cost nothing and a printed fake score earns nothing.

<details><summary>More details</summary>

- The expected outputs never leave the host, which compares them to the returned values. Importing the file starts nothing (the demo runs only under `__main__`), so to train with it: `from main import unit_test_reward`, then `GRPOTrainer(model=..., reward_funcs=unit_test_reward, train_dataset=...)` with `prompt` and `tests` columns.
- If grading itself fails (a sandbox can't start, the network drops), that completion's reward is `None`, not `0.0`: TRL leaves `None` out of the group's baseline and gives it zero advantage, so an infrastructure error never counts as a wrong answer.

</details>

## Next steps

- [Run RL rollouts in parallel sandboxes and score them](../parallel-rollouts/)
- [TRL's guide to custom reward functions](https://huggingface.co/docs/trl/main/en/grpo_trainer#using-a-custom-reward-function)
- [Run untrusted AI code with no internet and a hard timeout](../../02-code-interpreter/untrusted-code/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
