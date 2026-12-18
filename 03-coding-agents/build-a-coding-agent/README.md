# Build a coding agent that edits, runs and tests code

Claude reads a repo, writes a fix and runs the tests through three tools you run in a sandbox; then you rerun the tests and print the diff.

**Done when:** it prints `Tests before: 1 passed, 1 failed`, the agent's steps, `Tests after: 2 passed, 0 failed` and the diff of its fix.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- build-a-coding-agent` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/build-a-coding-agent
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readdirSync, readFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const pathInput = { path: { type: "string", description: "Path relative to the repository root" } };
const tools: Anthropic.Tool[] = [
  {
    name: "read_file",
    description: "Read a file in the repository.",
    input_schema: { type: "object", properties: pathInput, required: ["path"] },
  },
  {
    name: "write_file",
    description: "Replace a file in the repository with new content.",
    input_schema: {
      type: "object",
      properties: { ...pathInput, content: { type: "string", description: "The whole new file" } },
      required: ["path", "content"],
    },
  },
  {
    name: "run_command",
    description: "Run a shell command in the repository folder. Returns its exit code and output.",
    input_schema: { type: "object", properties: { command: { type: "string" } }, required: ["command"] },
  },
];
const task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check.";
const repo = "/home/user/repo";

// Runs a command and returns its result even when it exits non-zero, since failing tests are useful output.
async function run(sbx: Sandbox, command: string) {
  return sbx.commands.run(command, { cwd: repo, timeoutMs: 60_000 }).catch((e) => {
    if (e instanceof CommandExitError) return e;
    throw e;
  });
}
const count = (out: string, word: string) => out.match(new RegExp(`^# ${word} (\\d+)$`, "m"))?.[1];

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const local = new URL("../repo/", import.meta.url);
  const files = readdirSync(local);
  for (const name of files) await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"));
  await run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start");
  console.log(`Uploaded ${files.length} files to ${repo}`);
  const before = (await run(sbx, "npm test")).stdout;
  console.log(`Tests before: ${count(before, "pass")} passed, ${count(before, "fail")} failed`);

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];
  for (let turn = 0; turn < 20; turn++) {
    const reply = await anthropic.messages.create({ model: "claude-opus-5-5", max_tokens: 4096, tools, messages });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      for (const b of reply.content) if (b.type === "text") console.log(`Claude: ${b.text}`);
      break;
    }
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      const input = call.input as { path?: string; content?: string; command?: string };
      console.log(`> ${call.name} ${input.path ?? input.command}`);
      let output: string;
      if (call.name === "read_file") output = await sbx.files.read(`${repo}/${input.path}`);
      else if (call.name === "write_file") {
        await sbx.files.write(`${repo}/${input.path}`, input.content ?? "");
        output = "written";
      } else {
        const r = await run(sbx, input.command ?? "");
        output = `exit code ${r.exitCode}\n${r.stdout}${r.stderr}`;
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: output });
    }
    messages.push({ role: "user", content: results });
  }

  // Check the agent's work yourself instead of trusting its last message.
  const after = (await run(sbx, "npm test")).stdout;
  console.log(`Tests after: ${count(after, "pass")} passed, ${count(after, "fail")} failed`);
  console.log((await run(sbx, "git diff")).stdout);
} finally {
  await sbx.kill();
}
```

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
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
    run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start")
    print(f"Uploaded {len(files)} files to {repo}")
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
            if call.name == "read_file":
                output = sbx.files.read(f"{repo}/{args['path']}")
            elif call.name == "write_file":
                sbx.files.write(f"{repo}/{args['path']}", args["content"])
                output = "written"
            else:
                r = run(sbx, args["command"])
                output = f"exit code {r.exit_code}\n{r.stdout}{r.stderr}"
            results.append({"type": "tool_result", "tool_use_id": call.id, "content": output})
        messages.append({"role": "user", "content": results})

    # Check the agent's work yourself instead of trusting its last message.
    after = run(sbx, "npm test").stdout
    print(f"Tests after: {count(after, 'pass')} passed, {count(after, 'fail')} failed")
    print(run(sbx, "git diff").stdout)
```

</details>

## What you'll see

```text
Sandbox h-fe73c71d4011-d7d72e0446742bf9 is ready
Uploaded 3 files to /home/user/repo
Tests before: 1 passed, 1 failed
> read_file slugify.test.js
> read_file slugify.js
> write_file slugify.js
> run_command npm test
Claude: Fixed slugify: every run of characters that are not letters or digits now becomes one dash, and dashes at the ends are dropped. Both tests pass.
Tests after: 2 passed, 0 failed
diff --git a/slugify.js b/slugify.js
index 4874ae3..b0443f9 100644
--- a/slugify.js
+++ b/slugify.js
@@ -1,4 +1,4 @@
 // Turns a title into a URL slug: "Hello, World!" becomes "hello-world".
 export function slugify(title) {
-  return title.toLowerCase().replaceAll(" ", "-");
+  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
 }
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- [`repo/`](repo/) is a three-file Node.js project with one failing test; the program uploads it with `files.write` and commits it with git, so the diff shows only the agent's change.
- Three tools give Claude a repository: `read_file` and `write_file` map to `files.read` and `files.write`, and `run_command` maps to `commands.run` in the repo folder.
- A command that exits non-zero throws `CommandExitError` (Python: `CommandExitException`), which carries the exit code and output, so failing tests go back to Claude as a normal `tool_result`.
- After Claude answers, the program runs `npm test` itself and prints `git diff`, so the result does not rest on the model saying it worked.

## Next steps

- [Run Claude Code on a repo in a sandbox and get the diff back](../claude-code-headless/)
- [Race coding agents in parallel sandboxes and keep the patch that passes](../parallel-agents/)
- [Run commands](https://blinkvm.dev/docs/sandboxes/commands/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Build a coding agent that edits, runs and tests code" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/build-a-coding-agent/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- build-a-coding-agent
4. Done when: it prints `Tests before: 1 passed, 1 failed`, the agent's steps, `Tests after: 2 passed, 0 failed` and the diff of its fix.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
