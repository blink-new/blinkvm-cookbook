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
