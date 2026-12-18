# Race coding agents in parallel sandboxes and keep the patch that passes

Run three Claude Code agents at once, one sandbox each, with a different approach each; run the tests on every patch and keep the one that passes.

**Done when:** it prints each candidate's test counts marked `kept` or `rejected`, then the kept patch's diff; in the scripted CI run, candidates 1 and 2 are rejected and `Candidate 3: 2 passed, 0 failed, kept`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 6 s | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- parallel-agents` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/03-coding-agents/parallel-agents
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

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
const count = (out: string, word: string) => Number(out.match(new RegExp(`^# ${word} (\\d+)$`, "m"))?.[1] ?? 0);

async function candidate(approach: string, n: number) {
  const sbx = await Sandbox.create("claude", { envs, secrets, timeoutMs: 5 * 60_000 });
  console.log(`Candidate ${n}: sandbox ${sbx.sandboxId} is ready`);
  try {
    for (const name of readdirSync(local)) {
      await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"), { user: "user" });
    }
    await run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start");
    const prompt = `${task} Approach: ${approach}`;
    await run(sbx, `claude -p ${JSON.stringify(prompt)} --model claude-opus-5-5 --dangerously-skip-permissions`, 240_000);
    // Judge each patch yourself, not by what the agent says. Put the original tests back first, so a candidate
    // cannot pass by editing them.
    for (const name of testFiles) {
      await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"), { user: "user" });
    }
    const tests = await run(sbx, "npm test");
    const passedNames = new Set([...tests.stdout.matchAll(/^ok \d+ - (.*)$/gm)].map((m) => m[1]));
    const diff = (await run(sbx, "git diff")).stdout;
    // Keep a patch only when npm test exits 0, every original test passes, and the patch changes something.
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

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import os
import re
import shlex
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from blinkvm import CommandExitException, Sandbox

task = "The tests in this Node.js repository fail. Fix the bug and run npm test to check."
# Each candidate gets the same task and a different approach, in a sandbox of its own.
approaches = [
    "Trim the title, then replace each space with a dash.",
    "Remove punctuation, then replace each space with a dash.",
    "Replace each run of characters that are not letters or digits with one dash, then drop dashes at the ends.",
]
repo = "/home/user/repo"
local = Path(__file__).parent.parent / "repo"
# The original test files and the names of the tests in them.
test_files = sorted(local.glob("*.test.js"))
test_names = [name for f in test_files for name in re.findall(r'^test\("([^"]+)"', f.read_text(), re.M)]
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
    return int(m.group(1)) if m else 0


def candidate(n, approach):
    with Sandbox.create("claude", envs=envs, secrets=secrets, timeout=300) as sbx:
        print(f"Candidate {n}: sandbox {sbx.sandbox_id} is ready")
        for f in local.iterdir():
            sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
        run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start")
        prompt = f"{task} Approach: {approach}"
        run(sbx, f"claude -p {shlex.quote(prompt)} --model claude-opus-5-5 --dangerously-skip-permissions", timeout=240)
        # Judge each patch yourself, not by what the agent says. Put the original tests back first, so a candidate
        # cannot pass by editing them.
        for f in test_files:
            sbx.files.write(f"{repo}/{f.name}", f.read_text(), user="user")
        tests = run(sbx, "npm test")
        passed_names = set(re.findall(r"^ok \d+ - (.*)$", tests.stdout, re.M))
        diff = run(sbx, "git diff").stdout
        # Keep a patch only when npm test exits 0, every original test passes, and the patch changes something.
        good = tests.exit_code == 0 and all(t in passed_names for t in test_names) and diff.strip() != ""
        out = tests.stdout
        return {"n": n, "passed": count(out, "pass"), "failed": count(out, "fail"), "good": good, "diff": diff}


for i, a in enumerate(approaches, 1):
    print(f"Candidate {i} tries: {a}")
with ThreadPoolExecutor(len(approaches)) as pool:
    results = list(pool.map(candidate, range(1, len(approaches) + 1), approaches))
kept = next((r for r in results if r["good"]), None)
for r in results:
    print(f"Candidate {r['n']}: {r['passed']} passed, {r['failed']} failed, {'kept' if r is kept else 'rejected'}")
if not kept:
    raise SystemExit("No candidate made every test pass")
print(f"Kept the patch from candidate {kept['n']}:\n{kept['diff']}")
```

</details>

## What you'll see

```text
Candidate 1 tries: Trim the title, then replace each space with a dash.
Candidate 2 tries: Remove punctuation, then replace each space with a dash.
Candidate 3 tries: Replace each run of characters that are not letters or digits with one dash, then drop dashes at the ends.
Candidate 1: sandbox h-8640472b76d0-0eb191b26515c5d5 is ready
Candidate 3: sandbox h-8640472b76d0-f78bc7f440bedb02 is ready
Candidate 2: sandbox h-8640472b76d0-2064de9e911c1e06 is ready
Candidate 1: 1 passed, 1 failed, rejected
Candidate 2: 1 passed, 1 failed, rejected
Candidate 3: 2 passed, 0 failed, kept
Kept the patch from candidate 3:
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

- [`repo/`](repo/) is a three-file Node.js project with one failing test. Each candidate gets its own `claude` sandbox, a copy of the repo through `files.write`, its own approach, and your key through `secrets`, masked as `[REDACTED]` in output.
- `Promise.allSettled` (Python: a `ThreadPoolExecutor`) runs the three `Sandbox.create` and `claude -p` calls at once, so the race takes about as long as one agent.
- After each agent finishes, the program puts the original test file back and runs `npm test`. It keeps the first patch where `npm test` exits 0, every original test passes and `git diff` is not empty; it rejects the others, and every sandbox is deleted.
- With your own key, Claude writes each patch, so any candidate can win, or none (then the program exits with an error). In CI, a scripted model makes candidates 1 and 2 fail a test and candidate 3 pass both.

## Next steps

- [Run Claude Code, Codex or OpenCode on a repo in a sandbox](../agent-cli/)
- [Build a coding agent that edits, runs and tests code](../build-a-coding-agent/)
- [Run coding agents](https://blinkvm.dev/docs/sandboxes/coding-agents/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Race coding agents in parallel sandboxes and keep the patch that passes" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/03-coding-agents/parallel-agents/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- parallel-agents
4. Done when: it prints each candidate's test counts marked `kept` or `rejected`, then the kept patch's diff; in the scripted CI run, candidates 1 and 2 are rejected and `Candidate 3: 2 passed, 0 failed, kept`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
