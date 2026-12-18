# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import json
import os
import re
import shlex
from pathlib import Path

from blinkvm import CommandExitException, Sandbox

task = "The tests in this Node.js repository fail. Find the bug, fix it, and run npm test to check."
repo = "/home/user/repo"
# Claude Code reads its key from the environment. It goes in as a secret, so the sandbox masks its value as [REDACTED]
# in any output; ANTHROPIC_BASE_URL goes in too when you go through a gateway.
secrets = {"ANTHROPIC_API_KEY": os.environ.get("ANTHROPIC_API_KEY", "")}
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


def count(out, word):
    m = re.search(rf"^# {word} (\d+)$", out, re.M)
    return m and m.group(1)


# The `claude` template has Claude Code installed.
with Sandbox.create("claude", envs=envs, secrets=secrets, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    local = Path(__file__).parent.parent / "repo"
    files = sorted(p for p in local.iterdir() if p.is_file())
    for f in files:
        sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
    run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start")
    print(f"Uploaded {len(files)} files to {repo}")
    before = run(sbx, "npm test").stdout
    print(f"Tests before: {count(before, 'pass')} passed, {count(before, 'fail')} failed")

    # -p runs one task with no prompts; stream-json prints each step as a line of JSON.
    agent = run(
        sbx,
        f"claude -p {shlex.quote(task)} --model claude-opus-5-5 --dangerously-skip-permissions "
        "--output-format stream-json --verbose",
        timeout=240,
    )
    for line in agent.stdout.splitlines():
        if not line.startswith("{"):
            continue
        event = json.loads(line)
        for block in event["message"]["content"] if event["type"] == "assistant" else []:
            if block["type"] == "tool_use":
                args = block["input"]
                print(f"> {block['name']} {args.get('file_path') or args.get('command') or ''}")
        if event["type"] == "result":
            print(f"Claude Code: {event['result']}")

    # Check the agent's work yourself instead of trusting its last message.
    after = run(sbx, "npm test").stdout
    print(f"Tests after: {count(after, 'pass')} passed, {count(after, 'fail')} failed")
    print(run(sbx, "git diff").stdout)
