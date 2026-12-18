# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import json
import re
from pathlib import Path

import anthropic
from blinkvm import CommandExitException, Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
path_input = {"path": {"type": "string", "description": "Path relative to the repository root"}}
tools = [
    {
        "name": "read_file",
        "description": "Read a file in the repository.",
        "input_schema": {"type": "object", "properties": path_input, "required": ["path"]},
    },
    {
        "name": "write_file",
        "description": "Replace a file in the repository with new content.",
        "input_schema": {
            "type": "object",
            "properties": {**path_input, "content": {"type": "string", "description": "The whole new file"}},
            "required": ["path", "content"],
        },
    },
    {
        "name": "run_command",
        "description": "Run a shell command in the repository folder. Returns its exit code and output.",
        "input_schema": {"type": "object", "properties": {"command": {"type": "string"}}, "required": ["command"]},
    },
]
task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check."
repo = "/home/user/repo"


def run(sbx, command):
    """Runs a command and returns its result even when it exits non-zero, since failing tests are useful output."""
    try:
        return sbx.commands.run(command, cwd=repo, timeout=60)
    except CommandExitException as e:
        return e


def count(out, word):
    m = re.search(rf"^# {word} (\d+)$", out, re.M)
    return m and m.group(1)


with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    local = Path(__file__).parent.parent / "repo"
    files = sorted(p for p in local.iterdir() if p.is_file())
    for f in files:
        sbx.files.write(f"{repo}/{f.name}", f.read_text())
    run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start && git tag start")
    print(f"Uploaded {len(files)} files to {repo}")
    # The original tests, their names and the test command, for grading the patch at the end.
    test_files = [f for f in files if f.name.endswith(".test.js")]
    test_names = [t for f in test_files for t in re.findall(r'^test\("([^"]+)"', f.read_text(), re.M)]
    test_command = json.loads((local / "package.json").read_text())["scripts"]["test"]
    before = run(sbx, "npm test").stdout
    print(f"Tests before: {count(before, 'pass')} passed, {count(before, 'fail')} failed")

    messages = [{"role": "user", "content": task}]
    for _ in range(20):
        reply = client.messages.create(model="claude-opus-5-5", max_tokens=4096, tools=tools, messages=messages)
        messages.append({"role": "assistant", "content": reply.content})
        calls = [b for b in reply.content if b.type == "tool_use"]
        if not calls:
            for b in reply.content:
                if b.type == "text":
                    print(f"Claude: {b.text}")
            break
        results = []
        for call in calls:
            args = call.input
            print(f"> {call.name} {args.get('path') or args.get('command')}")
            # A wrong path is the model's mistake to fix, so it goes back as an error result instead of ending the run.
            if call.name == "read_file":
                try:
                    output = sbx.files.read(f"{repo}/{args['path']}")
                except Exception as e:
                    output = f"error: {e}"
            elif call.name == "write_file":
                try:
                    sbx.files.write(f"{repo}/{args['path']}", args["content"])
                    output = "written"
                except Exception as e:
                    output = f"error: {e}"
            else:
                r = run(sbx, args["command"])
                output = f"exit code {r.exit_code}\n{r.stdout}{r.stderr}"
            results.append({"type": "tool_result", "tool_use_id": call.id, "content": output})
        messages.append({"role": "user", "content": results})

    # Grade the patch yourself: put the original tests back, run the original test command, and require a code change
    # that makes every original test pass.
    for f in test_files:
        sbx.files.write(f"{repo}/{f.name}", f.read_text())
    after = run(sbx, test_command)
    print(f"Tests after: {count(after.stdout, 'pass')} passed, {count(after.stdout, 'fail')} failed")
    diff = run(sbx, "git add -A && git diff --cached start").stdout
    print(diff)
    passed = set(re.findall(r"^ok \d+ - (.*)$", after.stdout, re.M))
    failing = [t for t in test_names if t not in passed]
    if not diff.strip():
        raise SystemExit("The agent left the code unchanged")
    if after.exit_code != 0 or failing:
        raise SystemExit(f"The original tests fail after the agent's change: {'; '.join(failing) or f'exit code {after.exit_code}'}")
