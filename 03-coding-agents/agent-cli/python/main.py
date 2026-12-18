# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import json
import os
import re
import sys
from pathlib import Path

from blinkvm import CommandExitException, Sandbox

# Each key is a template with that agent's CLI installed. `command` runs one task with no prompts; `key` names the one
# credential that agent needs, and `base_url` the variable a gateway's URL goes in.
agents = {
    "claude": {
        "command": 'claude -p "$TASK" --model claude-opus-5-5 --dangerously-skip-permissions',
        "key": "ANTHROPIC_API_KEY",
        "base_url": "ANTHROPIC_BASE_URL",
    },
    "codex": {
        "command": 'codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"',
        "key": "OPENAI_API_KEY",
        "base_url": "OPENAI_BASE_URL",
    },
    "opencode": {
        "command": 'opencode run -m anthropic/claude-opus-5-5 --auto "$TASK"',
        "key": "ANTHROPIC_API_KEY",
        "base_url": "ANTHROPIC_BASE_URL",
    },
}
agent = sys.argv[1] if len(sys.argv) > 1 else "claude"  # uv run main.py codex or uv run main.py opencode
if agent not in agents:
    raise SystemExit(f'Unknown agent "{agent}"; choose one of: {", ".join(agents)}')
spec = agents[agent]

task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check."
repo = "/home/user/repo"
key = os.environ.get(spec["key"])
if not key:
    raise SystemExit(f"Set {spec['key']} for {agent}. No key? From the cookbook root, npm run recipe -- agent-cli runs it with a fixed model reply.")
# Only the chosen agent's key goes in, as a secret: the sandbox masks its value as [REDACTED] in any output.
secrets = {spec["key"]: key}
envs = {}
base_url = os.environ.get(spec["base_url"])
if base_url:
    # OpenCode's Anthropic client takes the URL with /v1 at the end, as in https://api.anthropic.com/v1.
    envs[spec["base_url"]] = base_url.rstrip("/").removesuffix("/v1") + "/v1" if agent == "opencode" else base_url


def run(sbx, command, timeout=60):
    """Runs a command as `user` (Claude Code refuses to skip permission prompts as root) and returns its result even
    when it exits non-zero, since failing tests are useful output."""
    try:
        return sbx.commands.run(command, cwd=repo, user="user", envs={"TASK": task}, timeout=timeout)
    except CommandExitException as e:
        return e


def count(out, word):
    m = re.search(rf"^# {word} (\d+)$", out, re.M)
    return m and m.group(1)


with Sandbox.create(agent, envs=envs, secrets=secrets, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    local = Path(__file__).parent.parent / "repo"
    files = sorted(p for p in local.iterdir() if p.is_file())
    for f in files:
        sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
    run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start && git tag start")
    print(f"Uploaded {len(files)} files to {repo}")
    # The original tests, their names and the test command, for grading the patch at the end.
    test_files = [f for f in files if f.name.endswith(".test.js")]
    test_names = [t for f in test_files for t in re.findall(r'^test\("([^"]+)"', f.read_text(), re.M)]
    test_command = json.loads((local / "package.json").read_text())["scripts"]["test"]
    before = run(sbx, "npm test").stdout
    print(f"Tests before: {count(before, 'pass')} passed, {count(before, 'fail')} failed")

    if agent == "codex":
        # Codex takes its base URL from a model provider entry in its config file.
        url = base_url or "https://api.openai.com/v1"
        config = (
            'model_provider = "api"\n\n[model_providers.api]\nname = "OpenAI API"\n'
            f'base_url = "{url}"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n'
        )
        sbx.files.write("/home/user/.codex/config.toml", config, user="user")
    print(f"Running {spec['command']}")
    result = run(sbx, spec["command"], timeout=240)
    if result.exit_code != 0:
        raise SystemExit(f"{agent} exited with code {result.exit_code}:\n{(result.stderr or result.stdout)[-2000:]}")
    print(f"{agent} says: {result.stdout.strip()}")

    # Grade the patch yourself: put the original tests back, run the original test command, and require a code change
    # that makes every original test pass.
    for f in test_files:
        sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
    after = run(sbx, test_command)
    print(f"Tests after: {count(after.stdout, 'pass')} passed, {count(after.stdout, 'fail')} failed")
    diff = run(sbx, "git add -A && git diff --cached start").stdout
    print(diff)
    passed = set(re.findall(r"^ok \d+ - (.*)$", after.stdout, re.M))
    failing = [t for t in test_names if t not in passed]
    if not diff.strip():
        raise SystemExit(f"{agent} left the code unchanged")
    if after.exit_code != 0 or failing:
        raise SystemExit(f"The original tests fail after {agent}'s change: {'; '.join(failing) or f'exit code {after.exit_code}'}")
