# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import os
import re
from pathlib import Path

from blinkvm import CommandExitException, Sandbox

# Each key is a template with that agent's CLI installed; each command runs one task with no prompts.
agents = {
    "codex": 'codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"',
    "claude": 'claude -p "$TASK" --dangerously-skip-permissions',
    "gemini": 'gemini -p "$TASK" --yolo',
    "opencode": 'opencode run -m anthropic/claude-opus-5-5 --auto "$TASK"',
}
agent = "codex"  # change this one word to run another agent

task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check."
repo = "/home/user/repo"
# Pass on whichever model keys you have; a gateway's base URL goes with them.
keys = ["OPENAI_API_KEY", "OPENAI_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "GEMINI_API_KEY"]
envs = {k: os.environ[k] for k in keys if os.environ.get(k)}


def run(sbx, command, timeout=60):
    """Returns a command's result even when it exits non-zero, since failing tests are useful output."""
    try:
        return sbx.commands.run(command, cwd=repo, user="user", envs={"TASK": task}, timeout=timeout)
    except CommandExitException as e:
        return e


def count(out, word):
    m = re.search(rf"^# {word} (\d+)$", out, re.M)
    return m and m.group(1)


with Sandbox.create(agent, envs=envs, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    local = Path(__file__).parent.parent / "repo"
    files = sorted(p for p in local.iterdir() if p.is_file())
    for f in files:
        sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
    run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start")
    print(f"Uploaded {len(files)} files to {repo}")
    before = run(sbx, "npm test").stdout
    print(f"Tests before: {count(before, 'pass')} passed, {count(before, 'fail')} failed")

    if agent == "codex":
        # Codex takes a base URL only from a model provider entry in its config file.
        base_url = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")
        config = (
            'model_provider = "api"\n\n[model_providers.api]\nname = "OpenAI API"\n'
            f'base_url = "{base_url}"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n'
        )
        sbx.files.write("/home/user/.codex/config.toml", config, user="user")
    print(f"Running {agents[agent]}")
    result = run(sbx, agents[agent], timeout=240)
    print(f"{agent} says: {result.stdout.strip()}")

    # Check the agent's work yourself instead of trusting its last message.
    after = run(sbx, "npm test").stdout
    print(f"Tests after: {count(after, 'pass')} passed, {count(after, 'fail')} failed")
    print(run(sbx, "git diff").stdout)
