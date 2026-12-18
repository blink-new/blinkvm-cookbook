# Build a coding agent that edits, runs and tests code

Claude reads a repo, writes a fix and runs the tests through three tools you run in a sandbox; then you rerun the tests and print the diff.

**Done when:** it prints `Tests before: 1 passed, 1 failed`, the agent's steps, `Tests after: 2 passed, 0 failed` and the diff of its fix; unchanged code or a failing original test makes it exit with an error.

![Your agent's loop made 4 tool calls: read_file slugify.test.js, read_file slugify.js, write_file slugify.js, run_command npm test. Tests went from 1 passed, 1 failed to 2 passed, 0 failed](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 3–5 s plus the model's own time | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/build-a-coding-agent
   ```

4. Run the TypeScript variant (Node 22.18 or later, runs in about 3 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, ANTHROPIC_API_KEY, runs in about 5 s): `cd python && uv run main.py`

   No model key? From the cookbook root, `npm run recipe -- build-a-coding-agent:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `typescript`, `python`; `npm run recipe -- build-a-coding-agent` runs them all.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Build a coding agent that edits, runs and tests code" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/build-a-coding-agent/typescript
   3. npm install && node index.ts
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- build-a-coding-agent:typescript
   4. Done when: it prints `Tests before: 1 passed, 1 failed`, the agent's steps, `Tests after: 2 passed, 0 failed` and the diff of its fix; unchanged code or a failing original test makes it exit with an error.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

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
  await run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start && git tag start");
  console.log(`Uploaded ${files.length} files to ${repo}`);
  // The original tests, their names and the test command, for grading the patch at the end.
  const testFiles = files.filter((f) => f.endsWith(".test.js"));
  const testNames = testFiles.flatMap((f) => [...readFileSync(new URL(f, local), "utf8").matchAll(/^test\("([^"]+)"/gm)].map((m) => m[1]));
  const testCommand: string = JSON.parse(readFileSync(new URL("package.json", local), "utf8")).scripts.test;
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
      // A wrong path is the model's mistake to fix, so it goes back as an error result instead of ending the run.
      if (call.name === "read_file") output = await sbx.files.read(`${repo}/${input.path}`).catch((e) => `error: ${(e as Error).message}`);
      else if (call.name === "write_file") {
        output = await sbx.files.write(`${repo}/${input.path}`, input.content ?? "").then(() => "written", (e) => `error: ${(e as Error).message}`);
      } else {
        const r = await run(sbx, input.command ?? "");
        output = `exit code ${r.exitCode}\n${r.stdout}${r.stderr}`;
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: output });
    }
    messages.push({ role: "user", content: results });
  }

  // Grade the patch yourself: put the original tests back, run the original test command, and require a code change
  // that makes every original test pass.
  for (const f of testFiles) await sbx.files.write(`${repo}/${f}`, readFileSync(new URL(f, local), "utf8"));
  const after = await run(sbx, testCommand);
  console.log(`Tests after: ${count(after.stdout, "pass")} passed, ${count(after.stdout, "fail")} failed`);
  const diff = (await run(sbx, "git add -A && git diff --cached start")).stdout;
  console.log(diff);
  const passed = new Set([...after.stdout.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1]));
  const failing = testNames.filter((t) => !passed.has(t));
  if (!diff.trim()) throw new Error("The agent left the code unchanged");
  if (after.exitCode !== 0 || failing.length) {
    throw new Error(`The original tests fail after the agent's change: ${failing.join("; ") || `exit code ${after.exitCode}`}`);
  }
} finally {
  await sbx.kill();
}
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-fe73c71d4011-6abc5f65205035fa is ready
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

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- [`repo/`](repo/) is a three-file Node.js project with one failing test; the program uploads it with `files.write` and commits it with git, so the diff shows only the agent's change.
- Three tools give Claude a repository: `read_file` and `write_file` map to `files.read` and `files.write`, and `run_command` maps to `commands.run` in the repo folder.
- A command that exits non-zero throws `CommandExitError` (Python: `CommandExitException`), which carries the exit code and output, so failing tests go back to Claude as a normal `tool_result`.

<details><summary>More details</summary>

- After Claude answers, the program puts the original test files back, runs the original test command, and exits with an error unless the code changed and every original test passes. It prints the counts and `git diff`, so the result does not rest on the model saying it worked.

</details>

## Next steps

- [Run Claude Code, Codex or OpenCode on a repo in a sandbox](../agent-cli/)
- [Race coding agents in parallel sandboxes and keep the patch that passes](../parallel-agents/)
- [Run commands](https://blinkvm.dev/docs/sandboxes/commands/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
