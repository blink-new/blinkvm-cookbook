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
