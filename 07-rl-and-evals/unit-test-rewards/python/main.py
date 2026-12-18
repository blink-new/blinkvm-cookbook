# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import json
import re

from blinkvm import CommandExitException, Sandbox

# Runs the model's code, then each test on its own, and prints how many passed. Lives in the sandbox, never here.
GRADER = """
import json, sys
src, tests = open(sys.argv[1]).read(), json.load(open(sys.argv[2]))
scope, passed = {}, 0
try:
    exec(src, scope)
    for t in tests:
        try:
            exec(t, scope)
            passed += 1
        except Exception:
            pass
except Exception:
    pass
print(json.dumps({"passed": passed, "total": len(tests)}))
"""


def unit_test_reward(completions, tests, **kwargs):
    """A TRL reward function: the share of unit tests each completion's code passes, from 0.0 to 1.0."""
    rewards = []
    with Sandbox.create(timeout=300) as sbx:
        print(f"Sandbox {sbx.sandbox_id} is ready")
        sbx.files.write("/home/user/grader.py", GRADER)
        for i, (completion, cases) in enumerate(zip(completions, tests), 1):
            text = completion[0]["content"] if isinstance(completion, list) else completion
            match = re.search(r"```(?:python)?\n(.*?)```", text, re.S)
            sbx.files.write(f"/home/user/c{i}.py", match.group(1) if match else text)
            sbx.files.write(f"/home/user/c{i}.json", json.dumps(cases))
            try:
                # `timeout 5` stops code that never returns; it then earns 0.
                run = sbx.commands.run(f"cd ~ && timeout 5 python3 grader.py c{i}.py c{i}.json")
            except CommandExitException as e:
                print(f"Completion {i}: {'timed out after 5 s' if e.exit_code == 124 else 'crashed'}, reward 0.0")
                rewards.append(0.0)
                continue
            score = json.loads(run.stdout)
            reward = score["passed"] / score["total"]
            print(f"Completion {i}: {score['passed']} of {score['total']} tests passed, reward {reward}")
            rewards.append(reward)
    return rewards


TESTS = [
    "assert fizzbuzz(3) == 'Fizz'",
    "assert fizzbuzz(10) == 'Buzz'",
    "assert fizzbuzz(7) == '7'",
    "assert fizzbuzz(30) == 'FizzBuzz'",
]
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
wrong = """```python
def fizzbuzz(n):
    while n > 0:
        n += 1
```"""

# What GRPOTrainer passes: one completion per sample, plus each dataset column (here `tests`) as a keyword argument.
rewards = unit_test_reward(prompts=["Write fizzbuzz(n)."] * 3, completions=[correct, partial, wrong], tests=[TESTS] * 3)
print(f"Rewards: {rewards}")
