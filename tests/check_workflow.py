# /// script
# requires-python = ">=3.10"
# dependencies = ["pyyaml==6.0.5"]
# ///
"""Checks a CI-runner recipe's workflow, then runs the job's own commands, before it runs on BlinkVM runners.

    uv run tests/check_workflow.py <workflow.yml> [--on EVENT] [--runs-on LABEL] [--uses ACTION] [--run COMMAND]
                                   [--with ACTION KEY VALUE] [--exec JOB]

It fails unless the file is a valid GitHub Actions workflow, every job asks for a runner label BlinkVM publishes (read
live from https://blinkvm.dev/.well-known/agent.json, or from the file in BLINKVM_LABELS_FILE) and every job has
well-formed steps. The other options check the parsed workflow, so a comment or an `echo` can't satisfy them:
  --on EVENT              the workflow triggers on EVENT
  --runs-on LABEL         some job runs on exactly this label
  --uses ACTION           some step uses ACTION (any version)
  --run COMMAND           some step's `run` has a line that is exactly COMMAND (comments and blank lines aside)
  --with ACTION KEY VALUE the step that uses ACTION has `with: KEY` containing VALUE
  --exec JOB              then runs JOB's `run` steps in order from the repository root, stopping at the first failure,
                          so the test runs what the workflow runs (its `uses` steps are the runner's setup)
"""
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

import yaml

args = sys.argv[1:]
if not args:
    sys.exit(__doc__)
path = Path(args.pop(0))
checks = []
while args:
    flag = args.pop(0)
    n = 3 if flag == "--with" else 1
    if len(args) < n:
        sys.exit(f"{flag} needs {n} value(s)")
    checks.append((flag, args[:n]))
    del args[:n]

with open(path, encoding="utf-8") as f:
    workflow = yaml.safe_load(f)
if not isinstance(workflow, dict):
    sys.exit(f"{path}: not a workflow")

if os.environ.get("BLINKVM_LABELS_FILE"):
    published = json.loads(Path(os.environ["BLINKVM_LABELS_FILE"]).read_text())["labels"]
else:
    with urllib.request.urlopen(
        urllib.request.Request("https://blinkvm.dev/.well-known/agent.json", headers={"User-Agent": "blinkvm-cookbook"}),
        timeout=30,
    ) as r:
        published = json.load(r)["labels"]
labels = {name: (platform, int(vcpus)) for platform, sizes in published.items() for vcpus, name in sizes.items()}

jobs = workflow.get("jobs") or {}
if not isinstance(jobs, dict) or not jobs:
    sys.exit(f"{path}: no jobs")
on = workflow.get("on", workflow.get(True))  # PyYAML reads a bare `on:` key as True
events = {on} if isinstance(on, str) else set(on) if isinstance(on, (list, dict)) else set()
if not events:
    sys.exit(f"{path}: no triggers")


def commands(run):
    """The command lines of a `run` script: comments and blank lines dropped, whitespace trimmed."""
    return [line.strip() for line in str(run).splitlines() if line.strip() and not line.strip().startswith("#")]


steps_all = []
for name, job in jobs.items():
    if not isinstance(job, dict):
        sys.exit(f"job {name}: not a mapping")
    runs_on = job.get("runs-on")
    base = re.sub(r"-kvm$", "", str(runs_on))  # a -kvm label is the same size with /dev/kvm
    if base not in labels:
        sys.exit(f"job {name}: runs-on {runs_on!r} is not a BlinkVM label ({', '.join(sorted(labels))})")
    steps = job.get("steps") or []
    if not isinstance(steps, list) or not steps:
        sys.exit(f"job {name}: has no steps")
    for i, step in enumerate(steps, 1):
        if not isinstance(step, dict) or ("uses" in step) == ("run" in step):
            sys.exit(f"job {name}: step {i} needs exactly one of `uses` or `run`")
        if "run" in step and not commands(step["run"]):
            sys.exit(f"job {name}: step {i} runs nothing")
    steps_all += [(name, s) for s in steps]
    platform, vcpus = labels[base]
    uses = [s["uses"].split("@")[0] for s in steps if "uses" in s]
    runs = [" && ".join(commands(s["run"])) for s in steps if "run" in s]
    print(f"Job {name} runs on {runs_on}: {platform}, {vcpus} vCPUs")
    print(f"  {len(steps)} steps: {', '.join(uses + runs)}")

exec_jobs = []
for flag, vals in checks:
    if flag == "--on":
        ok = vals[0] in events
    elif flag == "--runs-on":
        ok = any(str(j.get("runs-on")) == vals[0] for j in jobs.values())
    elif flag == "--run":
        ok = any(vals[0] in commands(s.get("run", "")) for _, s in steps_all)
    elif flag == "--uses":
        ok = any(str(s.get("uses", "")).split("@")[0] == vals[0] for _, s in steps_all)
    elif flag == "--with":
        action, key, value = vals
        ok = any(
            str(s.get("uses", "")).split("@")[0] == action and value in str((s.get("with") or {}).get(key, ""))
            for _, s in steps_all
        )
    elif flag == "--exec":
        ok = vals[0] in jobs
        exec_jobs.append(vals[0])
    else:
        sys.exit(f"unknown option {flag}")
    if not ok:
        sys.exit(f"{path}: check failed: {flag} {' '.join(vals)}")
    if flag != "--exec":
        print(f"  checked: {flag[2:]} {' '.join(vals)}")
print(f"{path} is a valid workflow for BlinkVM runners")

# The repository root is the folder that holds .github/workflows/.
root = path.resolve().parent.parent.parent
for name in exec_jobs:
    for i, step in enumerate(jobs[name]["steps"], 1):
        if "run" not in step:
            continue
        print(f"Run step {i} of job {name}: {' && '.join(commands(step['run']))}", flush=True)
        done = subprocess.run(["bash", "-eo", "pipefail", "-c", str(step["run"])], cwd=root)
        if done.returncode != 0:
            sys.exit(f"job {name}: step {i} failed (exit {done.returncode})")
