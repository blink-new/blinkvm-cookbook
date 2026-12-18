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
# /opt/grade/result.json. The expected outputs never enter the sandbox.
GRADER = r"""
import json, os, subprocess, sys
func, inputs = sys.argv[1], json.load(open("/opt/grade/inputs.json"))
CALL = "import json, os, sys; sys.path.insert(0, '/home/user/work'); import solution; " \
       "os.write(int(sys.argv[1]), json.dumps(getattr(solution, sys.argv[2])(*json.loads(sys.argv[3]))).encode())"
results = []
for args in inputs:
    r, w = os.pipe()
    p = subprocess.Popen([sys.executable, "-c", CALL, str(w), func, json.dumps(args)], pass_fds=(w,), user="user",
                         group="user", cwd="/home/user/work", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.close(w)
    try:
        p.wait(timeout=5)
    except subprocess.TimeoutExpired:
        p.kill(); p.wait(); os.close(r)
        results.append({"status": "timeout"}); continue
    data = os.read(r, 65536); os.close(r)
    try:
        results.append({"status": "ok", "value": json.loads(data)} if p.returncode == 0 else {"status": "error"})
    except ValueError:
        results.append({"status": "malformed"})
json.dump(results, open("/opt/grade/result.json", "w"))
"""


async def grade(i, text, cases):
    match = re.search(r"```(?:python)?\n(.*?)```", text, re.S)
    # A fresh sandbox per completion with no internet: one completion can't touch another's files or score.
    async with await AsyncSandbox.create(timeout=120, allow_internet_access=False) as sbx:
        await sbx.files.write("/home/user/work/solution.py", match.group(1) if match else text)
        await sbx.files.write("/opt/grade/grade.py", GRADER, user="root")
        await sbx.files.write("/opt/grade/inputs.json", json.dumps([args for args, _ in cases]), user="root")
        await sbx.commands.run("chmod 700 /opt/grade", user="root")
        await sbx.commands.run(f"python3 /opt/grade/grade.py {FUNCTION}", user="root", timeout=60)
        results = json.loads(await sbx.files.read("/opt/grade/result.json", user="root"))
    passed = sum(r["status"] == "ok" and r["value"] == want for r, (_, want) in zip(results, cases))
    statuses = sorted({r["status"] for r in results} - {"ok"})
    note = f" ({', '.join(statuses)})" if statuses else ""
    print(f"Completion {i}: {passed} of {len(cases)} tests passed{note}, reward {passed / len(cases)}")
    return passed / len(cases)


async def unit_test_reward(completions, tests, **kwargs):
    """A TRL reward function: the share of unit tests each completion's code passes, from 0.0 to 1.0."""
    texts = [c[0]["content"] if isinstance(c, list) else c for c in completions]
    scores = await asyncio.gather(*(grade(i, t, cases) for i, (t, cases) in enumerate(zip(texts, tests), 1)),
                                  return_exceptions=True)
    for i, s in enumerate(scores, 1):
        if isinstance(s, BaseException):
            print(f"Completion {i}: could not be graded ({s}), reward 0.0")  # one failure never sinks the batch
    return [0.0 if isinstance(s, BaseException) else s for s in scores]


# Each test is (arguments, expected return value). The expected values stay here, on the host.
FUNCTION = "fizzbuzz"
TESTS = [([3], "Fizz"), ([10], "Buzz"), ([7], "7"), ([30], "FizzBuzz")]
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

# What GRPOTrainer passes: one completion per sample, plus each dataset column (here `tests`) as a keyword argument.
completions = [correct, partial, never_ends, debug_prints, hack]
rewards = asyncio.run(unit_test_reward(prompts=["Write fizzbuzz(n)."] * 5, completions=completions, tests=[TESTS] * 5))
print(f"Rewards: {rewards}")
