# /// script
# requires-python = ">=3.10"
# dependencies = ["pyyaml==6.0.5"]
# ///
"""Checks a CI-runner recipe's workflow before it runs on BlinkVM runners.

    uv run tests/check_workflow.py <workflow.yml> [--runs-on LABEL] [--run TEXT] [--uses ACTION] [--with ACTION KEY VALUE]

It fails unless the file is a valid GitHub Actions workflow, every job asks for a runner label BlinkVM publishes (read
live from https://blinkvm.dev/.well-known/agent.json) and every job has well-formed steps. The other options check the
parsed workflow, so a commented-out line can't satisfy them:
  --runs-on LABEL         some job runs on exactly this label
  --run TEXT              some step's `run` contains TEXT
  --uses ACTION           some step uses ACTION (any version)
  --with ACTION KEY VALUE the step that uses ACTION has `with: KEY` containing VALUE
"""
import json
import re
import sys
import urllib.request

import yaml

args = sys.argv[1:]
path = args.pop(0)
checks = []
while args:
    flag = args.pop(0)
    n = 3 if flag == "--with" else 1
    checks.append((flag, args[:n]))
    del args[:n]

with open(path, encoding="utf-8") as f:
    workflow = yaml.safe_load(f)

with urllib.request.urlopen(
    urllib.request.Request("https://blinkvm.dev/.well-known/agent.json", headers={"User-Agent": "blinkvm-cookbook"}),
    timeout=30,
) as r:
    published = json.load(r)["labels"]
labels = {name: (platform, int(vcpus)) for platform, sizes in published.items() for vcpus, name in sizes.items()}

jobs = workflow.get("jobs") or {}
if not jobs:
    sys.exit(f"{path}: no jobs")
if not (workflow.get("on") or workflow.get(True)):  # PyYAML reads a bare `on:` key as True
    sys.exit(f"{path}: no triggers")
steps_all = []
for name, job in jobs.items():
    runs_on = job.get("runs-on")
    base = re.sub(r"-kvm$", "", str(runs_on))  # a -kvm label is the same size with /dev/kvm
    if base not in labels:
        sys.exit(f"job {name}: runs-on {runs_on!r} is not a BlinkVM label ({', '.join(sorted(labels))})")
    steps = job.get("steps") or []
    if not steps:
        sys.exit(f"job {name}: has no steps")
    for i, step in enumerate(steps, 1):
        if not isinstance(step, dict) or ("uses" in step) == ("run" in step):
            sys.exit(f"job {name}: step {i} needs exactly one of `uses` or `run`")
    steps_all += [(name, runs_on, s) for s in steps]
    platform, vcpus = labels[base]
    uses = [s["uses"].split("@")[0] for s in steps if "uses" in s]
    runs = [s["run"].strip() for s in steps if "run" in s]
    print(f"Job {name} runs on {runs_on}: {platform}, {vcpus} vCPUs")
    print(f"  {len(steps)} steps: {', '.join(uses + runs)}")

for flag, vals in checks:
    if flag == "--runs-on":
        ok = any(str(j.get("runs-on")) == vals[0] for j in jobs.values())
    elif flag == "--run":
        ok = any(vals[0] in str(s.get("run", "")) for _, _, s in steps_all)
    elif flag == "--uses":
        ok = any(str(s.get("uses", "")).split("@")[0] == vals[0] for _, _, s in steps_all)
    elif flag == "--with":
        action, key, value = vals
        ok = any(
            str(s.get("uses", "")).split("@")[0] == action and value in str((s.get("with") or {}).get(key, ""))
            for _, _, s in steps_all
        )
    else:
        sys.exit(f"unknown option {flag}")
    if not ok:
        sys.exit(f"{path}: check failed: {flag} {' '.join(vals)}")
    print(f"  checked: {flag[2:]} {' '.join(vals)}")
print(f"{path} is a valid workflow for BlinkVM runners")
