# Run Claude Code on a repo in a sandbox and get the diff back

Upload a repo with a failing test, run Claude Code headless in a `claude` sandbox, then rerun the tests and print the diff it made.

**Done when:** it prints `Tests before: 1 passed, 1 failed`, each tool Claude Code used, `Tests after: 2 passed, 0 failed` and the diff.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 5 s | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- claude-code-headless` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/claude-code-headless
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readdirSync, readFileSync } from "node:fs";
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

const task = "The tests in this Node.js repository fail. Find the bug, fix it, and run npm test to check.";
const repo = "/home/user/repo";
// Claude Code reads its key from the environment. It goes in as a secret, so the sandbox masks its value as [REDACTED]
// in any output; ANTHROPIC_BASE_URL goes in too when you go through a gateway.
const secrets = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? "" };
const envs: Record<string, string> = {};
if (process.env.ANTHROPIC_BASE_URL) envs.ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL;

// Runs a command as `user`, since Claude Code refuses to skip permission prompts as root, and returns its result
// even when it exits non-zero, since failing tests are useful output.
async function run(sbx: Sandbox, command: string, timeoutMs = 60_000) {
  return sbx.commands.run(command, { cwd: repo, user: "user", timeoutMs }).catch((e) => {
    if (e instanceof CommandExitError) return e;
    throw e;
  });
}
const count = (out: string, word: string) => out.match(new RegExp(`^# ${word} (\\d+)$`, "m"))?.[1];

// The `claude` template has Claude Code installed.
const sbx = await Sandbox.create("claude", { envs, secrets, timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const local = new URL("../repo/", import.meta.url);
  const files = readdirSync(local);
  for (const name of files) {
    await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"), { user: "user" });
  }
  await run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start");
  console.log(`Uploaded ${files.length} files to ${repo}`);
  const before = (await run(sbx, "npm test")).stdout;
  console.log(`Tests before: ${count(before, "pass")} passed, ${count(before, "fail")} failed`);

  // -p runs one task with no prompts; stream-json prints each step as a line of JSON.
  const agent = await run(
    sbx,
    `claude -p ${JSON.stringify(task)} --model claude-opus-5-5 --dangerously-skip-permissions --output-format stream-json --verbose`,
    240_000,
  );
  for (const line of agent.stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const event = JSON.parse(line);
    for (const block of event.type === "assistant" ? event.message.content : []) {
      if (block.type === "tool_use") console.log(`> ${block.name} ${block.input.file_path ?? block.input.command ?? ""}`);
    }
    if (event.type === "result") console.log(`Claude Code: ${event.result}`);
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
```

</details>

## What you'll see

```text
Sandbox h-b4d442872c61-1dc5e416fcd76ce4 is ready
Uploaded 3 files to /home/user/repo
Tests before: 1 passed, 1 failed
> Read /home/user/repo/slugify.js
> Edit /home/user/repo/slugify.js
> Bash npm test
Claude Code: Fixed slugify: every run of characters that are not letters or digits now becomes one dash, and dashes at the ends are dropped. Both tests pass.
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
- `Sandbox.create("claude", { envs, secrets })` starts a microVM with Claude Code installed. Your `ANTHROPIC_API_KEY` goes in through `secrets`, so its value is masked as `[REDACTED]` in any output; `ANTHROPIC_BASE_URL`, for a gateway, goes in `envs`.
- `commands.run` runs `claude -p` with `--dangerously-skip-permissions` as `user`: the sandbox is the boundary, so Claude Code needs no prompts.
- `--output-format stream-json` prints each step as JSON, so the program can show every tool call; then it reruns `npm test` itself and prints `git diff`.

## Next steps

- [Run Codex, Claude Code, Gemini CLI or OpenCode on a repo in a sandbox](../agent-cli/)
- [Race coding agents in parallel sandboxes and keep the patch that passes](../parallel-agents/)
- [Run coding agents](https://blinkvm.dev/docs/sandboxes/coding-agents/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run Claude Code on a repo in a sandbox and get the diff back" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/claude-code-headless/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- claude-code-headless
4. Done when: it prints `Tests before: 1 passed, 1 failed`, each tool Claude Code used, `Tests after: 2 passed, 0 failed` and the diff.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
