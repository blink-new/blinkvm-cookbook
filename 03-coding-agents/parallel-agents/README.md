# Race coding agents in parallel sandboxes and keep the patch that passes

Run three Claude Code agents at once, one sandbox each, with a different approach each; run the tests on every patch and keep the one that passes.

**Done when:** it prints each candidate's test counts marked `kept` or `rejected`, then the kept patch's diff; in the scripted CI run, candidates 1 and 2 are rejected, `Candidate 3: 2 passed, 0 failed, kept`, and the kept patch shows both `slugify.js` and the new `dashes.js`.

![Three agents raced in their own sandboxes. Candidate 1: 1 passed, 1 failed, rejected. Candidate 2: 1 passed, 1 failed, rejected. Candidate 3: 2 passed, 0 failed, kept. The patch from candidate 3 was kept](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 6 s plus the model's own time | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/parallel-agents
   ```

4. Run the TypeScript variant (Node 22.18 or later, runs in about 6 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, ANTHROPIC_API_KEY, runs in about 6 s): `cd python && uv run main.py`

   No model key? From the cookbook root, `npm run recipe -- parallel-agents:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `typescript`, `python`; `npm run recipe -- parallel-agents` runs them all.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Race coding agents in parallel sandboxes and keep the patch that passes" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/parallel-agents/typescript
   3. npm install && node index.ts
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- parallel-agents:typescript
   4. Done when: it prints each candidate's test counts marked `kept` or `rejected`, then the kept patch's diff; in the scripted CI run, candidates 1 and 2 are rejected, `Candidate 3: 2 passed, 0 failed, kept`, and the kept patch shows both `slugify.js` and the new `dashes.js`.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readdirSync, readFileSync } from "node:fs";
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

const task = "The tests in this Node.js repository fail. Fix the bug and run npm test to check.";
// Each candidate gets the same task and a different approach, in a sandbox of its own.
const approaches = [
  "Trim the title, then replace each space with a dash.",
  "Remove punctuation, then replace each space with a dash.",
  "Replace each run of characters that are not letters or digits with one dash, then drop dashes at the ends.",
];
const repo = "/home/user/repo";
const local = new URL("../repo/", import.meta.url);
// The original test files and the names of the tests in them.
const testFiles = readdirSync(local).filter((f) => f.endsWith(".test.js"));
const testNames = testFiles.flatMap((f) =>
  [...readFileSync(new URL(f, local), "utf8").matchAll(/^test\("([^"]+)"/gm)].map((m) => m[1]),
);
// Claude Code reads its key from the environment. It goes in as a secret, so the sandbox masks its value as [REDACTED]
// in any output; ANTHROPIC_BASE_URL goes in too when you go through a gateway.
if (!process.env.ANTHROPIC_API_KEY)
  throw new Error("Set ANTHROPIC_API_KEY. No key? From the cookbook root, npm run recipe -- parallel-agents runs it with a fixed model reply.");
const secrets = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY };
const envs: Record<string, string> = {};
if (process.env.ANTHROPIC_BASE_URL) envs.ANTHROPIC_BASE_URL = process.env.ANTHROPIC_BASE_URL;

// Runs a command as `user`, since Claude Code refuses to skip permission prompts as root, and returns its result
// even when it exits non-zero, since failing tests are useful output.
async function run(sbx: Sandbox, command: string, timeoutMs = 60_000, runEnvs: Record<string, string> = {}) {
  return sbx.commands.run(command, { cwd: repo, user: "user", timeoutMs, envs: runEnvs }).catch((e) => {
    if (e instanceof CommandExitError) return e;
    throw e;
  });
}
// The original test command, read here, so an edited package.json in the sandbox can't change what runs.
const testCommand: string = JSON.parse(readFileSync(new URL("package.json", local), "utf8")).scripts.test;
const count = (out: string, word: string) => Number(out.match(new RegExp(`^# ${word} (\\d+)$`, "m"))?.[1] ?? 0);

async function candidate(approach: string, n: number) {
  const sbx = await Sandbox.create("claude", { envs, secrets, timeoutMs: 5 * 60_000 });
  console.log(`Candidate ${n}: sandbox ${sbx.sandboxId} is ready`);
  try {
    for (const name of readdirSync(local)) {
      await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"), { user: "user" });
    }
    // A local git identity lets the agent commit too; the patch below still counts its commits.
    await run(sbx, "git init -q && git config user.name agent && git config user.email agent@example.com && git add -A && git commit -qm start && git tag start");
    const prompt = `${task} Approach: ${approach}`;
    // The prompt goes in as an environment variable, so nothing in it is ever read as shell syntax.
    await run(sbx, `claude -p "$PROMPT" --model claude-opus-5-5 --dangerously-skip-permissions`, 240_000, { PROMPT: prompt });
    // Judge each patch yourself, not by what the agent says. Put the original tests back first, so a candidate
    // cannot pass by editing them.
    for (const name of testFiles) {
      await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"), { user: "user" });
    }
    const tests = await run(sbx, testCommand);
    const passedNames = new Set([...tests.stdout.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1]));
    // Everything since the starting commit, including commits the agent made and new files it never added.
    const diff = (await run(sbx, "git add -A && git diff --cached start")).stdout;
    // Keep a patch only when the original test command (not the agent's npm test) exits 0, every original test
    // passes, and the patch changes something.
    const good = tests.exitCode === 0 && testNames.every((t) => passedNames.has(t)) && diff.trim() !== "";
    return { n, passed: count(tests.stdout, "pass"), failed: count(tests.stdout, "fail"), good, diff };
  } finally {
    await sbx.kill();
  }
}

approaches.forEach((a, i) => console.log(`Candidate ${i + 1} tries: ${a}`));
// allSettled waits for every candidate, so each one's sandbox is deleted even when another fails.
const settled = await Promise.allSettled(approaches.map((a, i) => candidate(a, i + 1)));
const results = settled.flatMap((s, i) => {
  if (s.status === "fulfilled") return [s.value];
  console.log(`Candidate ${i + 1} failed to run: ${s.reason}`);
  return [];
});
const kept = results.find((r) => r.good);
for (const r of results) {
  console.log(`Candidate ${r.n}: ${r.passed} passed, ${r.failed} failed, ${r === kept ? "kept" : "rejected"}`);
}
if (!kept) throw new Error("No candidate made every test pass");
console.log(`Kept the patch from candidate ${kept.n}:\n${kept.diff}`);
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Candidate 1 tries: Trim the title, then replace each space with a dash.
Candidate 2 tries: Remove punctuation, then replace each space with a dash.
Candidate 3 tries: Replace each run of characters that are not letters or digits with one dash, then drop dashes at the ends.
Candidate 3: sandbox h-8640472b76d0-334c64d43b67ac8a is ready
Candidate 1: sandbox h-8640472b76d0-dc34267b5a487583 is ready
Candidate 2: sandbox h-8640472b76d0-0fb472631ddaa364 is ready
Candidate 1: 1 passed, 1 failed, rejected
Candidate 2: 1 passed, 1 failed, rejected
Candidate 3: 2 passed, 0 failed, kept
Kept the patch from candidate 3:
diff --git a/dashes.js b/dashes.js
new file mode 100644
index 0000000..add0054
--- /dev/null
+++ b/dashes.js
@@ -0,0 +1,2 @@
+// Replaces each run of characters that are not letters or digits with one dash, then drops dashes at the ends.
+export const dashes = (text) => text.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
diff --git a/slugify.js b/slugify.js
index 4874ae3..98ccc03 100644
--- a/slugify.js
+++ b/slugify.js
@@ -1,4 +1,6 @@
+import { dashes } from "./dashes.js";
+
 // Turns a title into a URL slug: "Hello, World!" becomes "hello-world".
 export function slugify(title) {
-  return title.toLowerCase().replaceAll(" ", "-");
+  return dashes(title.toLowerCase());
 }
```

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- [`repo/`](repo/) is a three-file Node.js project with one failing test. Each candidate gets its own `claude` sandbox, a copy of the repo through `files.write`, its own approach, and your key through `secrets`, masked as `[REDACTED]` in output.
- `Promise.allSettled` (Python: a `ThreadPoolExecutor`) runs the three `Sandbox.create` and `claude -p` calls at once, so the race takes about as long as one agent.
- After each agent finishes, the program puts the original test file back and runs the repo's original test command, read from [`repo/package.json`](repo/package.json) on your machine, so a candidate can't change what runs by editing its own `package.json`; the agent's own `npm test` is only its check. The program keeps the first patch where that command exits 0, every original test passes and the patch is not empty; it rejects the others, and every sandbox is deleted.

<details><summary>More details</summary>

- The patch is `git add -A && git diff --cached start`: everything that changed since the starting commit, including commits the agent made and new files it never added.
- With your own key, Claude writes each patch, so any candidate may pass, or none may (then the program exits with an error). In CI, a scripted model makes candidates 1 and 2 fail a test; candidate 3 passes both, commits its fix to `slugify.js` and leaves its new `dashes.js` helper uncommitted, and the kept patch shows both files.

</details>

## Next steps

- [Run Claude Code, Codex or OpenCode on a repo in a sandbox](../agent-cli/)
- [Build a coding agent that edits, runs and tests code](../build-a-coding-agent/)
- [Run coding agents](https://blinkvm.dev/docs/sandboxes/coding-agents/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
