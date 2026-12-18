# Score model-written Python with unit tests as a TRL GRPO reward

A TRL reward function that runs each completion's code against unit tests in a sandbox and returns the share of tests it passes.

**Done when:** it prints `Rewards: [1.0, 0.5, 0.0]` for a correct, a half-right and a never-ending completion.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 7 s | under $0.001 | Python | a BlinkVM key |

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

3. Run it:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### Python: `python/main.py`

```python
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
```

## What you'll see

```text
Sandbox h-6facc05f3187-05bb1a8cc24a4f4e is ready
Completion 1: 4 of 4 tests passed, reward 1.0
Completion 2: 2 of 4 tests passed, reward 0.5
Completion 3: timed out after 5 s, reward 0.0
Rewards: [1.0, 0.5, 0.0]
```

## How it works

- `unit_test_reward(completions, tests, **kwargs)` has TRL's reward-function signature: TRL passes the completions plus each dataset column (here `tests`) as keyword arguments and expects one float per completion.
- For each completion it takes the code out of the ```python block, writes it and its tests with `files.write`, and runs a small grader with `commands.run`. Each test runs on its own, so the reward is the share that pass.
- Model code runs in the sandbox, never in your training process. `timeout 5` stops code that never returns, which then earns 0.0.
- To train with it, pass it to TRL: `GRPOTrainer(model=..., reward_funcs=unit_test_reward, train_dataset=...)`, with a dataset that has `prompt` and `tests` columns. This recipe calls it the way GRPOTrainer does, without installing TRL.

## Next steps

- [Run 1,000 RL rollouts in parallel sandboxes and score them](../parallel-rollouts/)
- [TRL's guide to custom reward functions](https://huggingface.co/docs/trl/main/en/grpo_trainer#using-a-custom-reward-function)
- [Run untrusted AI code with no internet and a hard timeout](../../02-code-interpreter/untrusted-code/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Score model-written Python with unit tests as a TRL GRPO reward" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/07-rl-and-evals/unit-test-rewards/python
3. uv run main.py
4. Done when: it prints `Rewards: [1.0, 0.5, 0.0]` for a correct, a half-right and a never-ending completion.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
