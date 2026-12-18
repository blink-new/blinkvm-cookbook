# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import json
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
# The original test files and the names of the tests in them.
test_files = sorted(local.glob("*.test.js"))
test_names = [name for f in test_files for name in re.findall(r'^test\("([^"]+)"', f.read_text(), re.M)]
# Claude Code reads its key from the environment. It goes in as a secret, so the sandbox masks its value as [REDACTED]
# in any output; ANTHROPIC_BASE_URL goes in too when you go through a gateway.
if not os.environ.get("ANTHROPIC_API_KEY"):
    raise SystemExit("Set ANTHROPIC_API_KEY. No key? From the cookbook root, npm run recipe -- parallel-agents runs it with a fixed model reply.")
secrets = {"ANTHROPIC_API_KEY": os.environ["ANTHROPIC_API_KEY"]}
envs = {}
if os.environ.get("ANTHROPIC_BASE_URL"):
    envs["ANTHROPIC_BASE_URL"] = os.environ["ANTHROPIC_BASE_URL"]


def run(sbx, command, timeout=60):
    """Runs a command as `user`, since Claude Code refuses to skip permission prompts as root, and returns its result
    even when it exits non-zero, since failing tests are useful output."""
    try:
        return sbx.commands.run(command, cwd=repo, user="user", timeout=timeout)
    except CommandExitException as e:
        return e


# The original test command, read here, so an edited package.json in the sandbox can't change what runs.
test_command = json.loads((local / "package.json").read_text())["scripts"]["test"]


def count(out, word):
    m = re.search(rf"^# {word} (\d+)$", out, re.M)
    return int(m.group(1)) if m else 0


def candidate(n, approach):
    with Sandbox.create("claude", envs=envs, secrets=secrets, timeout=300) as sbx:
        print(f"Candidate {n}: sandbox {sbx.sandbox_id} is ready")
        for f in local.iterdir():
            sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
        # A local git identity lets the agent commit too; the patch below still counts its commits.
        run(sbx, "git init -q && git config user.name agent && git config user.email agent@example.com && git add -A && git commit -qm start && git tag start")
        prompt = f"{task} Approach: {approach}"
        run(sbx, f"claude -p {shlex.quote(prompt)} --model claude-opus-5-5 --dangerously-skip-permissions", timeout=240)
        # Judge each patch yourself, not by what the agent says. Put the original tests back first, so a candidate
        # cannot pass by editing them.
        for f in test_files:
            sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
        tests = run(sbx, test_command)
        passed_names = set(re.findall(r"^ok \d+ - (.*)$", tests.stdout, re.M))
        # Everything since the starting commit, including commits the agent made and new files it never added.
        diff = run(sbx, "git add -A && git diff --cached start").stdout
        # Keep a patch only when the original test command (not the agent's npm test) exits 0, every original test
        # passes, and the patch changes something.
        good = tests.exit_code == 0 and all(t in passed_names for t in test_names) and diff.strip() != ""
        out = tests.stdout
        return {"n": n, "passed": count(out, "pass"), "failed": count(out, "fail"), "good": good, "diff": diff}


for i, a in enumerate(approaches, 1):
    print(f"Candidate {i} tries: {a}")
with ThreadPoolExecutor(len(approaches)) as pool:
    results = list(pool.map(candidate, range(1, len(approaches) + 1), approaches))
kept = next((r for r in results if r["good"]), None)
for r in results:
    print(f"Candidate {r['n']}: {r['passed']} passed, {r['failed']} failed, {'kept' if r is kept else 'rejected'}")
if not kept:
    raise SystemExit("No candidate made every test pass")
print(f"Kept the patch from candidate {kept['n']}:\n{kept['diff']}")
