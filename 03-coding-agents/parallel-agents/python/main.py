# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import os
import re
import shlex
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from blinkvm import CommandExitException, Sandbox

task = "The tests in this Node.js repository fail. Fix the bug and run npm test to check."
# Each candidate gets the same task and a different approach, in a sandbox of its own.
approaches = [
    "Trim the title, then replace each space with a dash.",
    "Remove punctuation, then replace each space with a dash.",
    "Replace each run of characters that are not letters or digits with one dash, then drop dashes at the ends.",
]
repo = "/home/user/repo"
local = Path(__file__).parent.parent / "repo"
# Claude Code reads its key from the environment, and ANTHROPIC_BASE_URL too when you go through a gateway.
envs = {"ANTHROPIC_API_KEY": os.environ.get("ANTHROPIC_API_KEY", "")}
if os.environ.get("ANTHROPIC_BASE_URL"):
    envs["ANTHROPIC_BASE_URL"] = os.environ["ANTHROPIC_BASE_URL"]


def run(sbx, command, timeout=60):
    """Runs a command as `user`, since Claude Code refuses to skip permission prompts as root, and returns its result
    even when it exits non-zero, since failing tests are useful output."""
    try:
        return sbx.commands.run(command, cwd=repo, user="user", timeout=timeout)
    except CommandExitException as e:
        return e


def count(out, word):
    m = re.search(rf"^# {word} (\d+)$", out, re.M)
    return int(m.group(1)) if m else 0


def candidate(n, approach):
    with Sandbox.create("claude", envs=envs, timeout=300) as sbx:
        print(f"Candidate {n}: sandbox {sbx.sandbox_id} is ready")
        for f in local.iterdir():
            sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
        run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start")
        prompt = f"{task} Approach: {approach}"
        run(sbx, f"claude -p {shlex.quote(prompt)} --model claude-opus-5-5 --dangerously-skip-permissions", timeout=240)
        # Judge each patch by running the tests yourself, not by what the agent says.
        tests = run(sbx, "npm test").stdout
        diff = run(sbx, "git diff").stdout
        return {"n": n, "passed": count(tests, "pass"), "failed": count(tests, "fail"), "diff": diff}


for i, a in enumerate(approaches, 1):
    print(f"Candidate {i} tries: {a}")
with ThreadPoolExecutor(len(approaches)) as pool:
    results = list(pool.map(candidate, range(1, len(approaches) + 1), approaches))
kept = next((r for r in results if r["failed"] == 0 and r["passed"] > 0), None)
for r in results:
    print(f"Candidate {r['n']}: {r['passed']} passed, {r['failed']} failed, {'kept' if r is kept else 'rejected'}")
if not kept:
    raise SystemExit("No candidate made every test pass")
print(f"Kept the patch from candidate {kept['n']}:\n{kept['diff']}")
