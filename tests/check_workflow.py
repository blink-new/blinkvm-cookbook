# /// script
# requires-python = ">=3.10"
# dependencies = ["pyyaml==6.0.5"]
# ///
"""Checks a CI-runner recipe's workflow, then runs what its job runs, before it runs on BlinkVM runners.

    uv run tests/check_workflow.py <workflow.yml> [--on EVENT] [--runs-on LABEL] [--job JOB] [--uses ACTION]
        [--run COMMAND] [--with ACTION KEY VALUE] [--exec JOB] [--docker-build ACTION TAG]

It fails unless the file is a valid GitHub Actions workflow, every job asks for a runner label BlinkVM publishes (read
live from https://blinkvm.dev/.well-known/agent.json, or from the file in BLINKVM_LABELS_FILE) and every job has
well-formed steps. The other options check the parsed workflow, so a comment, an `echo` or a disabled step can't
satisfy them:
  --on EVENT              the workflow triggers on EVENT
  --runs-on LABEL         some job runs on exactly this label
  --job JOB               the checks below look only at JOB, and JOB and its steps must run unconditionally (no `if:`)
  --uses ACTION           a step uses ACTION (any version)
  --run COMMAND           a step's `run` has a line that is exactly COMMAND (comments and blank lines aside)
  --with ACTION KEY VALUE the step that uses ACTION has `with: KEY` equal to VALUE (or, for a list, a line equal to it)
  --exec JOB              like --job, then runs JOB's `run` steps in order from the repository root with their `env`
                          and `working-directory`, stopping at the first failure: the test runs what the workflow runs
  --docker-build ACTION TAG  the step that uses ACTION builds an existing `context` with a GitHub Actions cache whose
                          `cache-from` and `cache-to` use the same scope; then builds that context with docker as TAG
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
ARITY = {"--on": 1, "--runs-on": 1, "--job": 1, "--uses": 1, "--run": 1, "--with": 3, "--exec": 1, "--docker-build": 2}
checks = []
while args:
    flag = args.pop(0)
    if flag not in ARITY:
        sys.exit(f"unknown option {flag}")
    n = ARITY[flag]
    if len(args) < n or any(a.startswith("--") for a in args[:n]):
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


def action(step):
    return str(step.get("uses", "")).split("@")[0]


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
    platform, vcpus = labels[base]
    uses = [action(s) for s in steps if "uses" in s]
    runs = [" && ".join(commands(s["run"])) for s in steps if "run" in s]
    print(f"Job {name} runs on {runs_on}: {platform}, {vcpus} vCPUs")
    print(f"  {len(steps)} steps: {', '.join(uses + runs)}")

# Which job the step checks look at: the one named by --job or --exec, else every job.
scoped = [vals[0] for flag, vals in checks if flag in ("--job", "--exec")]
if len(set(scoped)) > 1:
    sys.exit("--job and --exec must name the same job")
for name in set(scoped):
    if name not in jobs:
        sys.exit(f"{path}: no job named {name}")
    if "if" in jobs[name]:
        sys.exit(f"job {name}: has an `if:` condition; this example's job must always run")
    for i, step in enumerate(jobs[name]["steps"], 1):
        if "if" in step:
            sys.exit(f"job {name}: step {i} has an `if:` condition; this example's steps must always run")
steps_in_scope = [s for name, job in jobs.items() if not scoped or name in scoped for s in job["steps"]]


def with_value(step, key):
    return (step.get("with") or {}).get(key)


def caches(value):
    """`type=gha,mode=max` entries as dicts, one per line."""
    return [dict(part.split("=", 1) for part in line.split(",") if "=" in part) for line in commands(value or "")]


docker = []
for flag, vals in checks:
    if flag == "--on":
        ok = vals[0] in events
    elif flag == "--runs-on":
        ok = any(str(j.get("runs-on")) == vals[0] for j in jobs.values())
    elif flag in ("--job", "--exec"):
        ok = True
    elif flag == "--run":
        ok = any(vals[0] in commands(s.get("run", "")) for s in steps_in_scope)
    elif flag == "--uses":
        ok = any(action(s) == vals[0] for s in steps_in_scope)
    elif flag == "--with":
        name, key, value = vals
        ok = any(
            action(s) == name and (str(with_value(s, key)).strip() == value or value in commands(with_value(s, key) or ""))
            for s in steps_in_scope
        )
    elif flag == "--docker-build":
        name, tag = vals
        found = [s for s in steps_in_scope if action(s) == name]
        if len(found) != 1:
            sys.exit(f"{path}: check failed: expected one step using {name}, found {len(found)}")
        step = found[0]
        context = str(with_value(step, "context") or "").strip()
        root = path.resolve().parent.parent.parent
        if not context or context.startswith("/") or ".." in Path(context).parts or not (root / context).is_dir():
            sys.exit(f"{path}: check failed: {name} context {context!r} is not a folder in this repository")
        frm = [c for c in caches(with_value(step, "cache-from")) if c.get("type") == "gha"]
        to = [c for c in caches(with_value(step, "cache-to")) if c.get("type") == "gha"]
        if not frm or len(to) != 1:
            sys.exit(f"{path}: check failed: {name} needs a type=gha cache-from and one type=gha cache-to")
        scope = to[0].get("scope", "buildkit")  # the gha cache's default scope
        if not any(c.get("scope", "buildkit") == scope for c in frm):
            sys.exit(f"{path}: check failed: {name} saves the cache to scope {scope!r} but never restores from it")
        docker.append((root / context, tag))
        ok = True
    else:
        sys.exit(f"unknown option {flag}")
    if not ok:
        sys.exit(f"{path}: check failed: {flag} {' '.join(vals)}")
    if flag not in ("--exec", "--job", "--docker-build"):
        print(f"  checked: {flag[2:]} {' '.join(vals)}")
print(f"{path} is a valid workflow for BlinkVM runners")

root = path.resolve().parent.parent.parent  # the repository root holds .github/workflows/
for name in {vals[0] for flag, vals in checks if flag == "--exec"}:
    job = jobs[name]
    base_env = {**os.environ, **{str(k): str(v) for k, v in {**(workflow.get("env") or {}), **(job.get("env") or {})}.items()}}
    default_dir = ((job.get("defaults") or {}).get("run") or {}).get("working-directory", ".")
    for i, step in enumerate(job["steps"], 1):
        if "run" not in step:
            continue
        if "${{" in str(step["run"]) or "${{" in json.dumps(step.get("env") or {}):
            sys.exit(f"job {name}: step {i} uses a GitHub expression, which can't run outside GitHub Actions")
        if step.get("shell", "bash") != "bash":
            sys.exit(f"job {name}: step {i} uses shell {step['shell']!r}; only bash is supported here")
        cwd = root / str(step.get("working-directory", default_dir))
        env = {**base_env, **{str(k): str(v) for k, v in (step.get("env") or {}).items()}}
        print(f"Run step {i} of job {name}: {' && '.join(commands(step['run']))}", flush=True)
        done = subprocess.run(["bash", "-eo", "pipefail", "-c", str(step["run"])], cwd=cwd, env=env)
        if done.returncode != 0:
            sys.exit(f"job {name}: step {i} failed (exit {done.returncode})")

for context, tag in docker:
    print(f"Build {context.relative_to(root) if context != root else '.'} as {tag}", flush=True)
    try:
        done = subprocess.run(["docker", "build", "-t", tag, str(context)])
    except FileNotFoundError:
        sys.exit("docker is not installed here, so the image can't be built")
    if done.returncode != 0:
        sys.exit(f"docker build failed (exit {done.returncode})")
