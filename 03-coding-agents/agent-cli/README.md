# Run Claude Code, Codex or OpenCode on a repo in a sandbox

Run Claude Code, Codex or OpenCode headless on a repo with a failing test, in a sandbox made from that agent's template, then check the tests and print the diff.

**Done when:** it prints `Tests before: 1 passed, 1 failed`, the agent's answer, `Tests after: 2 passed, 0 failed` and the diff; a failed agent run, unchanged code or a failing original test makes it exit with an error.

![Before: 1 passed, 1 failed. claude -p fixed the code. After: 2 passed, 0 failed. The diff replaced title.toLowerCase().replaceAll(" ", "-"); with title.toLowerCase().replace(/\[^a-z0-9\]+/g, "-").replace(/^-+|-+$/g, "");](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 6–9 s plus the model's own time | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic or an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`) or your OpenAI key (`export OPENAI_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/agent-cli
   ```

4. Run the Claude Code · TypeScript variant with your Anthropic key (Node 22.18 or later, runs in about 6 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Or run the Codex · TypeScript variant with your OpenAI key (Node 22.18 or later, runs in about 6 s):

   ```sh
   cd typescript && npm install && node index.ts codex
   ```

   Other variants, from the same folder:

   - **Claude Code · Python** (uv, ANTHROPIC_API_KEY, runs in about 6 s): `cd python && uv run main.py`
   - **Codex · Python** (uv, OPENAI_API_KEY, runs in about 6 s): `cd python && uv run main.py codex`
   - **OpenCode · TypeScript** (Node 22.18 or later, ANTHROPIC_API_KEY, runs in about 9 s): `cd typescript && npm install && node index.ts opencode`
   - **OpenCode · Python** (uv, ANTHROPIC_API_KEY, runs in about 9 s): `cd python && uv run main.py opencode`

   No model key? From the cookbook root, `npm run recipe -- agent-cli:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `claude-typescript`, `claude-python`, `codex-typescript`, `codex-python`, `opencode-typescript`, `opencode-python`; `npm run recipe -- agent-cli` runs them all.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Claude Code · Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`
   - **Codex · Python**: `cd python && pip install blinkvm==1.0.6 && python main.py codex`
   - **OpenCode · Python**: `cd python && pip install blinkvm==1.0.6 && python main.py opencode`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Run Claude Code, Codex or OpenCode on a repo in a sandbox" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/agent-cli/typescript
   3. npm install && node index.ts
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- agent-cli:claude-typescript
   4. Done when: it prints `Tests before: 1 passed, 1 failed`, the agent's answer, `Tests after: 2 passed, 0 failed` and the diff; a failed agent run, unchanged code or a failing original test makes it exit with an error.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### Claude Code · TypeScript: `typescript/index.ts`

```ts
import { readdirSync, readFileSync } from "node:fs";
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

// Each key is a template with that agent's CLI installed. `command` runs one task with no prompts; `key` names the one
// credential that agent needs, and `baseUrl` the variable a gateway's URL goes in.
const agents: Record<string, { command: string; key: string; baseUrl: string }> = {
  claude: {
    command: `claude -p "$TASK" --model claude-opus-5-5 --dangerously-skip-permissions`,
    key: "ANTHROPIC_API_KEY",
    baseUrl: "ANTHROPIC_BASE_URL",
  },
  codex: {
    command: `codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"`,
    key: "OPENAI_API_KEY",
    baseUrl: "OPENAI_BASE_URL",
  },
  opencode: {
    command: `opencode run -m anthropic/claude-opus-5-5 --auto "$TASK"`,
    key: "ANTHROPIC_API_KEY",
    baseUrl: "ANTHROPIC_BASE_URL",
  },
};
const agent = process.argv[2] ?? "claude"; // node index.ts codex or node index.ts opencode runs another agent
const spec = agents[agent];
if (!spec) throw new Error(`Unknown agent "${agent}"; choose one of: ${Object.keys(agents).join(", ")}`);

const task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check.";
const repo = "/home/user/repo";
const key = process.env[spec.key];
if (!key) throw new Error(`Set ${spec.key} for ${agent}. No key? From the cookbook root, npm run recipe -- agent-cli runs it with a fixed model reply.`);
// Only the chosen agent's key goes in, as a secret: the sandbox masks its value as [REDACTED] in any output.
const secrets = { [spec.key]: key };
const envs: Record<string, string> = {};
const baseUrl = process.env[spec.baseUrl];
// OpenCode's Anthropic client takes the URL with /v1 at the end, as in https://api.anthropic.com/v1.
if (baseUrl) envs[spec.baseUrl] = agent === "opencode" ? `${baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "")}/v1` : baseUrl;

// Runs a command as `user` (Claude Code refuses to skip permission prompts as root) and returns its result even when
// it exits non-zero, since failing tests are useful output.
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
  await run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start && git tag start");
  console.log(`Uploaded ${files.length} files to ${repo}`);
  // The original tests, their names and the test command, for grading the patch at the end.
  const testFiles = files.filter((f) => f.endsWith(".test.js"));
  const testNames = testFiles.flatMap((f) => [...readFileSync(new URL(f, local), "utf8").matchAll(/^test\("([^"]+)"/gm)].map((m) => m[1]));
  const testCommand: string = JSON.parse(readFileSync(new URL("package.json", local), "utf8")).scripts.test;
  const before = (await run(sbx, "npm test")).stdout;
  console.log(`Tests before: ${count(before, "pass")} passed, ${count(before, "fail")} failed`);

  if (agent === "codex") {
    // Codex takes its base URL from a model provider entry in its config file.
    const url = baseUrl ?? "https://api.openai.com/v1";
    const config = `model_provider = "api"\n\n[model_providers.api]\nname = "OpenAI API"\nbase_url = "${url}"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n`;
    await sbx.files.write("/home/user/.codex/config.toml", config, { user: "user" });
  }
  console.log(`Running ${spec.command}`);
  const result = await run(sbx, spec.command, 240_000);
  if (result.exitCode !== 0) {
    throw new Error(`${agent} exited with code ${result.exitCode}:\n${(result.stderr || result.stdout).slice(-2000)}`);
  }
  console.log(`${agent} says: ${result.stdout.trim()}`);

  // Grade the patch yourself: put the original tests back, run the original test command, and require a code change
  // that makes every original test pass.
  for (const f of testFiles) await sbx.files.write(`${repo}/${f}`, readFileSync(new URL(f, local), "utf8"), { user: "user" });
  const after = await run(sbx, testCommand);
  console.log(`Tests after: ${count(after.stdout, "pass")} passed, ${count(after.stdout, "fail")} failed`);
  const diff = (await run(sbx, "git add -A && git diff --cached start")).stdout;
  console.log(diff);
  const passed = new Set([...after.stdout.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1]));
  const failing = testNames.filter((t) => !passed.has(t));
  if (!diff.trim()) throw new Error(`${agent} left the code unchanged`);
  if (after.exitCode !== 0 || failing.length) {
    throw new Error(`The original tests fail after ${agent}'s change: ${failing.join("; ") || `exit code ${after.exitCode}`}`);
  }
} finally {
  await sbx.kill();
}
```

The other variants:

- **Claude Code · Python**, **Codex · Python**, **OpenCode · Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-1c0bf86ed9b0-dfd0e6e2d6d78a04 is ready
Uploaded 3 files to /home/user/repo
Tests before: 1 passed, 1 failed
Running claude -p "$TASK" --model claude-opus-5-5 --dangerously-skip-permissions
claude says: Fixed slugify: every run of characters that are not letters or digits now becomes one dash, and dashes at the ends are dropped. Both tests pass.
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

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- [`repo/`](repo/) is a three-file Node.js project with one failing test; the program uploads it with `files.write` and commits it with git, so the diff shows only the agent's change.
- `Sandbox.create(agent, { envs, secrets })` starts the `claude`, `codex` or `opencode` template. Only that agent's key goes in, through `secrets`, so its value is masked as `[REDACTED]` in any output; a gateway's base URL goes in `envs`.
- `commands.run` runs the agent's headless command as `user` with the task in `$TASK`. Codex takes its base URL from a `[model_providers]` entry in `~/.codex/config.toml`, so the program writes one.

<details><summary>More details</summary>

- CI runs all three agents against a scripted model that makes each one's real tool calls (`mock` in [recipe.json](recipe.json)). Then the program puts the original test files back, runs the original test command, and exits with an error unless the code changed and every original test passes. It prints the counts and `git diff`, so the result does not rest on the model saying it worked.

</details>

## Next steps

- [Build a coding agent that edits, runs and tests code](../build-a-coding-agent/)
- [Race coding agents in parallel sandboxes and keep the patch that passes](../parallel-agents/)
- [Template gallery: coding agents](https://blinkvm.dev/docs/sandboxes/templates/gallery/#coding-agents)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
