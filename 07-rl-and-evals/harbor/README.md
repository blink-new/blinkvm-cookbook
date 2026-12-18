# Run and grade a Terminal-Bench task with Harbor on BlinkVM

Run Terminal-Bench 2.0's fix-git task with Harbor's reference solution in a BlinkVM sandbox and get its reward, with no model.

**Done when:** it prints `Oracle solution reward: 1.0` for the `fix-git` task, after deleting the template this run built (or reusing one an earlier run kept).

![Harbor ran the Terminal-Bench task fix-git on BlinkVM with reward 1.0: setup 58.1 s, solution 0.7 s, tests 5.8 s](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 80 s | under $0.002 | Python | a BlinkVM key |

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

3. Run it (uv):

   ```sh
   cd python && uv run main.py
   ```

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 'harbor[blinkvm] @ git+https://github.com/blink-new/harbor@dd141fc940bd98e500ceb0739681455dda0d219b' && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Run and grade a Terminal-Bench task with Harbor on BlinkVM" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/07-rl-and-evals/harbor/python
   3. uv run main.py
   4. Done when: it prints `Oracle solution reward: 1.0` for the `fix-git` task, after deleting the template this run built (or reusing one an earlier run kept).
   Then explain how python/main.py works and how I would use it in my project.
   ```

   </details>

## The code

### Python: `python/main.py`

`python/main.py`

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
import os
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

from blinkvm import Template

TASK = "fix-git"
here = Path(__file__).resolve().parent
jobs = Path(tempfile.mkdtemp())
builds = jobs / "builds.jsonl"
env = {**os.environ, "HARBOR_BUILDS_FILE": str(builds),
       "PYTHONPATH": os.pathsep.join(filter(None, [str(here), os.environ.get("PYTHONPATH")]))}
# Harbor rebuilds a failed or stale template under its old name, so remember which of its templates exist already.
existed = {t["name"] for t in Template.list() if t.get("name", "").startswith("harbor-")}
print(f"Running Terminal-Bench 2.0 task {TASK} with Harbor's oracle agent on BlinkVM")
try:
    # Harbor builds a template from the task's image the first time and reuses it after that.
    run = subprocess.run(
        [Path(sys.executable).parent / "harbor", "run", "-d", "terminal-bench@2.0", "-i", TASK, "-a", "oracle",
         "-e", "blinkvm_builds:RecordingBlinkVMEnvironment", "-n", "1", "-o", jobs, "--job-name", "job", "-y", "-q"],
        capture_output=True, text=True, env=env,
    )
    if run.returncode != 0:
        sys.exit(f"harbor run failed:\n{run.stdout}\n{run.stderr}")
finally:
    # Delete only a template that did not exist before this run and still holds the build this run started. One that
    # existed before is never deleted. Drop this loop to keep the template: the next run then starts in about 2 s.
    for line in builds.read_text().splitlines() if builds.exists() else []:
        built = json.loads(line)
        if built["name"] in existed:
            print(f"Kept template {built['name']}: it existed before this run")
        elif Template.get_info(built["name"]).get("buildSandboxId") == built["buildSandboxId"]:
            Template.delete(built["name"])
            print(f"Deleted template {built['name']}, which this run built")
        else:
            print(f"Kept template {built['name']}: another build replaced this run's")

if not builds.exists():
    print("Reused a template built by an earlier run")
for trial in (jobs / "job").glob(f"{TASK}__*/result.json"):
    r = json.loads(trial.read_text())
    log = (trial.parent / "trial.log").read_text()
    sandbox = next(line.split()[3] for line in log.splitlines() if line.startswith("Started BlinkVM sandbox"))
    took = {k: datetime.fromisoformat(r[k]["finished_at"]) - datetime.fromisoformat(r[k]["started_at"])
            for k in ("environment_setup", "agent_execution", "verifier")}
    print(f"Task {r['task_name']} ran in BlinkVM sandbox {sandbox}")
    print(f"Setup {took['environment_setup'].total_seconds():.1f} s, "
          f"solution {took['agent_execution'].total_seconds():.1f} s, tests {took['verifier'].total_seconds():.1f} s")
    print(f"Oracle solution reward: {r['verifier_result']['rewards']['reward']}")
```

`python/blinkvm_builds.py`

```python
# Harbor's BlinkVM environment, plus a record of each template build it starts, taken from the build call's answer.
# main.py passes it to `harbor run --env blinkvm_builds:RecordingBlinkVMEnvironment` and reads the record afterwards.
import json
import os

import httpx
from harbor.environments.blinkvm import BlinkVMEnvironment


class RecordingBlinkVMEnvironment(BlinkVMEnvironment):
    def _client(self, timeout: float = 120) -> httpx.AsyncClient:
        client = super()._client(timeout)

        async def record(response: httpx.Response) -> None:
            request = response.request
            if request.method == "POST" and request.url.path.rstrip("/").endswith("/templates") and response.is_success:
                await response.aread()
                answer = response.json()
                build = {"name": json.loads(request.content)["name"], "buildSandboxId": answer.get("buildSandboxId")}
                with open(os.environ["HARBOR_BUILDS_FILE"], "a") as f:
                    f.write(json.dumps(build) + "\n")

        client.event_hooks["response"].append(record)
        return client
```

## What you'll see

```text
Running Terminal-Bench 2.0 task fix-git with Harbor's oracle agent on BlinkVM
Deleted template harbor-fix-git-c953bdd907df, which this run built
Task fix-git ran in BlinkVM sandbox h-48624497517b-e5067a616e932f82
Setup 58.1 s, solution 0.7 s, tests 5.8 s
Oracle solution reward: 1.0
```

## How it works

- Harbor's BlinkVM environment is in review upstream ([harbor-framework/harbor#4890](https://github.com/harbor-framework/harbor/pull/4890)). Until it merges, the script header installs Harbor from that pull request's branch, pinned to commit `dd141fc9`.
- `harbor run -d terminal-bench@2.0 -i fix-git -a oracle` builds a BlinkVM template from the task's image (about a minute the first time), starts a sandbox from it, applies the task's reference solution, and runs the task's tests. The `oracle` agent calls no model.
- `blinkvm_builds.py` is Harbor's BlinkVM environment plus a record of each template build it starts: the name and `buildSandboxId` from the build call's answer. Before the run, a read-only `Template.list()` notes which `harbor-` templates already exist. Afterwards `Template.delete` removes only a template that was absent before and still holds this run's build; one that existed before is never deleted. Drop the delete loop to keep the template, and later runs start in about 2 s.

<details><summary>More details</summary>

- To grade a real agent, swap `-a oracle` for an agent such as `-a claude-code -m <model>`, and raise `-n` to run many trials at once.

</details>

## Next steps

- [Run RL rollouts in parallel sandboxes from one warm snapshot](../parallel-rollouts/)
- [Harbor's documentation](https://harborframework.com/docs)
- [Build a template with your tools](../../09-templates/custom-template/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
