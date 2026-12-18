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
