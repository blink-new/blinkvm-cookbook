# Run and grade a Terminal-Bench task with Harbor on BlinkVM

Run Terminal-Bench 2.0's fix-git task with Harbor's reference solution in a BlinkVM sandbox and get its reward, with no model.

**Done when:** it prints `Oracle solution reward: 1.0` for the `fix-git` task and deletes the template Harbor built.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 min | under $0.002 | Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/07-rl-and-evals/harbor
   ```

3. Run it:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 'harbor[blinkvm] @ git+https://github.com/blink-new/harbor@dd141fc940bd98e500ceb0739681455dda0d219b' && python main.py`

## The code

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.12"
# dependencies = [
#   "blinkvm==1.0.6",
#   "harbor[blinkvm] @ git+https://github.com/blink-new/harbor@dd141fc940bd98e500ceb0739681455dda0d219b",
# ]
# ///
# Harbor's BlinkVM environment is in review upstream (harbor-framework/harbor#4890), so this installs Harbor from
# that pull request's branch, pinned to one commit.
import json
import secrets
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

from blinkvm import Template

TASK = "fix-git"
# Harbor builds a template from the task's image and names it with this prefix; a fresh one per run lets us delete it.
prefix = f"cookbook-{secrets.token_hex(3)}"
harbor = Path(sys.executable).parent / "harbor"
jobs = Path(tempfile.mkdtemp())
print(f"Running Terminal-Bench 2.0 task {TASK} with Harbor's oracle agent on BlinkVM")
try:
    run = subprocess.run(
        [harbor, "run", "-d", "terminal-bench@2.0", "-i", TASK, "-a", "oracle", "-e", "blinkvm",
         "--ek", f"template_prefix={prefix}", "-n", "1", "-o", jobs, "--job-name", "fix-git", "-y", "-q"],
        capture_output=True, text=True,
    )
    if run.returncode != 0:
        sys.exit(f"harbor run failed:\n{run.stdout}\n{run.stderr}")
finally:
    # Drop this loop to keep the template: the next run of the same task then starts in about 2 s instead of a minute.
    for t in Template.list():
        if t.get("name", "").startswith(f"{prefix}-"):
            Template.delete(t["name"])
            print(f"Deleted template {t['name']}")

for trial in (jobs / "fix-git").glob(f"{TASK}__*/result.json"):
    r = json.loads(trial.read_text())
    log = (trial.parent / "trial.log").read_text()
    sandbox = next(line.split()[3] for line in log.splitlines() if line.startswith("Started BlinkVM sandbox"))
    took = {k: datetime.fromisoformat(r[k]["finished_at"]) - datetime.fromisoformat(r[k]["started_at"])
            for k in ("environment_setup", "agent_execution", "verifier")}
    print(f"Task {r['task_name']} ran in BlinkVM sandbox {sandbox}")
    print(f"Setup {took['environment_setup'].total_seconds():.1f} s (with the template build), "
          f"solution {took['agent_execution'].total_seconds():.1f} s, tests {took['verifier'].total_seconds():.1f} s")
    print(f"Oracle solution reward: {r['verifier_result']['rewards']['reward']}")
```

## What you'll see

```text
Running Terminal-Bench 2.0 task fix-git with Harbor's oracle agent on BlinkVM
Deleted template cookbook-c7bb1e-fix-git-c953bdd907df
Task fix-git ran in BlinkVM sandbox h-962faaabee08-71e281004dc8da1f
Setup 64.1 s (with the template build), solution 0.6 s, tests 5.4 s
Oracle solution reward: 1.0
```

## How it works

- Harbor's BlinkVM environment is in review upstream ([harbor-framework/harbor#4890](https://github.com/harbor-framework/harbor/pull/4890)). Until it merges, the script header installs Harbor from that pull request's branch, pinned to commit `dd141fc9`.
- `harbor run -d terminal-bench@2.0 -i fix-git -a oracle -e blinkvm` builds a BlinkVM template from the task's image (about a minute the first time), starts a sandbox from it, applies the task's reference solution, and runs the task's tests. The `oracle` agent calls no model.
- The reward comes from the trial's `result.json`. Harbor keeps templates to reuse; this recipe names them with a fresh `template_prefix` and deletes them with `Template.delete` at the end.
- To grade a real agent, swap `-a oracle` for an agent such as `-a claude-code -m <model>`, and raise `-n` to run many trials at once.

## Next steps

- [Run RL rollouts in parallel sandboxes from one warm snapshot](../parallel-rollouts/)
- [Harbor's documentation](https://harborframework.com/docs)
- [Build a template with your tools](../../09-templates/custom-template/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run and grade a Terminal-Bench task with Harbor on BlinkVM" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/07-rl-and-evals/harbor/python
3. uv run main.py
4. Done when: it prints `Oracle solution reward: 1.0` for the `fix-git` task and deletes the template Harbor built.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
