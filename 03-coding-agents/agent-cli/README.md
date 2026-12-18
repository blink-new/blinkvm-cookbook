# Run Codex, Claude Code, Gemini CLI or OpenCode on a repo in a sandbox

Run Codex, Claude Code, Gemini CLI or OpenCode headless on a repo with a failing test, in a sandbox made from that agent's template.

**Done when:** it prints `Tests before: 1 passed, 1 failed`, the agent's answer, `Tests after: 2 passed, 0 failed` and the diff.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 7 s | under $0.001 | TypeScript, Python | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- agent-cli` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/agent-cli
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readdirSync, readFileSync } from "node:fs";
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

// Each key is a template with that agent's CLI installed. `command` runs one task with no prompts; `key` names the one
// credential that agent needs, and `baseUrl` the variable a gateway's URL goes in.
const agents: Record<string, { command: string; key: string; baseUrl?: string }> = {
  codex: {
    command: `codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"`,
    key: "OPENAI_API_KEY",
    baseUrl: "OPENAI_BASE_URL",
  },
  claude: {
    command: `claude -p "$TASK" --dangerously-skip-permissions`,
    key: "ANTHROPIC_API_KEY",
    baseUrl: "ANTHROPIC_BASE_URL",
  },
  gemini: { command: `gemini -p "$TASK" --yolo`, key: "GEMINI_API_KEY" },
  opencode: {
    command: `opencode run -m anthropic/claude-opus-5-5 --auto "$TASK"`,
    key: "ANTHROPIC_API_KEY",
    baseUrl: "ANTHROPIC_BASE_URL",
  },
};
const agent = process.argv[2] ?? "codex"; // node index.ts claude, gemini or opencode runs another agent
const spec = agents[agent];
if (!spec) throw new Error(`Unknown agent "${agent}"; choose one of: ${Object.keys(agents).join(", ")}`);

const task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check.";
const repo = "/home/user/repo";
// Only the chosen agent's key goes in, as a secret: the sandbox masks its value as [REDACTED] in any output.
const secrets = { [spec.key]: process.env[spec.key] ?? "" };
const envs: Record<string, string> = {};
if (spec.baseUrl && process.env[spec.baseUrl]) envs[spec.baseUrl] = process.env[spec.baseUrl] as string;

// Returns a command's result even when it exits non-zero, since failing tests are useful output.
async function run(sbx: Sandbox, command: string, timeoutMs = 60_000) {
  return sbx.commands.run(command, { cwd: repo, user: "user", envs: { TASK: task }, timeoutMs }).catch((e) => {
    if (e instanceof CommandExitError) return e;
    throw e;
  });
}
const count = (out: string, word: string) => out.match(new RegExp(`^# ${word} (\\d+)$`, "m"))?.[1];

const sbx = await Sandbox.create(agent, { envs, secrets, timeoutMs: 5 * 60_000 });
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

  if (agent === "codex") {
    // Codex takes its base URL from a model provider entry in its config file.
    const baseUrl = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
    const config = `model_provider = "api"\n\n[model_providers.api]\nname = "OpenAI API"\nbase_url = "${baseUrl}"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n`;
    await sbx.files.write("/home/user/.codex/config.toml", config, { user: "user" });
  }
  console.log(`Running ${spec.command}`);
  const result = await run(sbx, spec.command, 240_000);
  console.log(`${agent} says: ${result.stdout.trim()}`);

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
import os
import re
import sys
from pathlib import Path

from blinkvm import CommandExitException, Sandbox

# Each key is a template with that agent's CLI installed. `command` runs one task with no prompts; `key` names the one
# credential that agent needs, and `base_url` the variable a gateway's URL goes in.
agents = {
    "codex": {
        "command": 'codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"',
        "key": "OPENAI_API_KEY",
        "base_url": "OPENAI_BASE_URL",
    },
    "claude": {
        "command": 'claude -p "$TASK" --dangerously-skip-permissions',
        "key": "ANTHROPIC_API_KEY",
        "base_url": "ANTHROPIC_BASE_URL",
    },
    "gemini": {"command": 'gemini -p "$TASK" --yolo', "key": "GEMINI_API_KEY"},
    "opencode": {
        "command": 'opencode run -m anthropic/claude-opus-5-5 --auto "$TASK"',
        "key": "ANTHROPIC_API_KEY",
        "base_url": "ANTHROPIC_BASE_URL",
    },
}
agent = sys.argv[1] if len(sys.argv) > 1 else "codex"  # uv run main.py claude, gemini or opencode runs another agent
if agent not in agents:
    raise SystemExit(f'Unknown agent "{agent}"; choose one of: {", ".join(agents)}')
spec = agents[agent]

task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check."
repo = "/home/user/repo"
# Only the chosen agent's key goes in, as a secret: the sandbox masks its value as [REDACTED] in any output.
secrets = {spec["key"]: os.environ.get(spec["key"], "")}
envs = {}
if spec.get("base_url") and os.environ.get(spec["base_url"]):
    envs[spec["base_url"]] = os.environ[spec["base_url"]]


def run(sbx, command, timeout=60):
    """Returns a command's result even when it exits non-zero, since failing tests are useful output."""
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
    run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start")
    print(f"Uploaded {len(files)} files to {repo}")
    before = run(sbx, "npm test").stdout
    print(f"Tests before: {count(before, 'pass')} passed, {count(before, 'fail')} failed")

    if agent == "codex":
        # Codex takes its base URL from a model provider entry in its config file.
        base_url = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")
        config = (
            'model_provider = "api"\n\n[model_providers.api]\nname = "OpenAI API"\n'
            f'base_url = "{base_url}"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n'
        )
        sbx.files.write("/home/user/.codex/config.toml", config, user="user")
    print(f"Running {spec['command']}")
    result = run(sbx, spec["command"], timeout=240)
    print(f"{agent} says: {result.stdout.strip()}")

    # Check the agent's work yourself instead of trusting its last message.
    after = run(sbx, "npm test").stdout
    print(f"Tests after: {count(after, 'pass')} passed, {count(after, 'fail')} failed")
    print(run(sbx, "git diff").stdout)
```

</details>

## What you'll see

```text
Sandbox h-e0ade5eb6150-33b350006fbf6376 is ready
Uploaded 3 files to /home/user/repo
Tests before: 1 passed, 1 failed
Running codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"
codex says: Fixed slugify: every run of characters that are not letters or digits now becomes one dash, and dashes at the ends are dropped. Both tests pass.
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
- `Sandbox.create(agent, { envs, secrets })` starts the agent's template. Only that agent's key goes in, through `secrets`, so its value is masked as `[REDACTED]` in any output; a gateway's base URL goes in `envs`. `node index.ts claude` (Python: `uv run main.py claude`) picks another of the four agents.
- Codex takes its base URL from a `[model_providers]` entry in `~/.codex/config.toml`, so the program writes one: it points at `OPENAI_BASE_URL` when you use a gateway, and at the OpenAI API otherwise.
- `commands.run` runs the agent as `user` with the task in `$TASK`; then the program reruns `npm test` itself and prints `git diff`.

## Next steps

- [Run Claude Code on a repo in a sandbox and get the diff back](../claude-code-headless/)
- [Race coding agents in parallel sandboxes and keep the patch that passes](../parallel-agents/)
- [Template gallery: coding agents](https://blinkvm.dev/docs/sandboxes/templates/gallery/#coding-agents)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run Codex, Claude Code, Gemini CLI or OpenCode on a repo in a sandbox" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/agent-cli/typescript
3. npm install && node index.ts
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- agent-cli
4. Done when: it prints `Tests before: 1 passed, 1 failed`, the agent's answer, `Tests after: 2 passed, 0 failed` and the diff.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
