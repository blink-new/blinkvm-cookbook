# /// script
# requires-python = ">=3.10"
# dependencies = ["pyyaml==6.0.5"]
# ///
"""Checks a CI-runner recipe's workflow before it runs on BlinkVM runners.

    uv run tests/check_workflow.py <workflow.yml>

It fails unless the file is a valid GitHub Actions workflow and every job asks for a runner label BlinkVM publishes
(read live from https://blinkvm.dev/.well-known/agent.json). The cookbook's runners workflow then runs the same steps
on real BlinkVM runners on every push to main.
"""
import json
import re
import sys
import urllib.request

import yaml

path = sys.argv[1]
# `--require TEXT` (repeatable): the workflow must contain this text, e.g. "npm test" or "cache-from: type=gha", so a
# recipe can't lose the step that makes it work and still pass.
required = [sys.argv[i + 1] for i, a in enumerate(sys.argv) if a == "--require" and i + 1 < len(sys.argv)]
with open(path, encoding="utf-8") as f:
    text = f.read()
workflow = yaml.safe_load(text)
for r in required:
    if r not in text:
        sys.exit(f"{path}: missing {r!r}")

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
for name, job in jobs.items():
    runs_on = job.get("runs-on")
    base = re.sub(r"-kvm$", "", str(runs_on))  # a -kvm label is the same size with /dev/kvm
    if base not in labels:
        sys.exit(f"job {name}: runs-on {runs_on!r} is not a BlinkVM label ({', '.join(sorted(labels))})")
    platform, vcpus = labels[base]
    steps = job.get("steps") or []
    if not steps:
        sys.exit(f"job {name}: has no steps")
    for i, step in enumerate(steps, 1):
        if not isinstance(step, dict) or ("uses" in step) == ("run" in step):
            sys.exit(f"job {name}: step {i} needs exactly one of `uses` or `run`")
    uses = [s["uses"].split("@")[0] for s in steps if "uses" in s]
    runs = [s["run"] for s in steps if "run" in s]
    print(f"Job {name} runs on {runs_on}: {platform}, {vcpus} vCPUs")
    print(f"  {len(steps)} steps: {', '.join(uses + runs)}")
print(f"{path} is a valid workflow for BlinkVM runners")
