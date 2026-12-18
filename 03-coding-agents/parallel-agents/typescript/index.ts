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
// Claude Code reads its key from the environment, and ANTHROPIC_BASE_URL too when you go through a gateway.
const envs: Record<string, string> = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? "" };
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
  const sbx = await Sandbox.create("claude", { envs, timeoutMs: 5 * 60_000 });
  console.log(`Candidate ${n}: sandbox ${sbx.sandboxId} is ready`);
  try {
    for (const name of readdirSync(local)) {
      await sbx.files.write(`${repo}/${name}`, readFileSync(new URL(name, local), "utf8"), { user: "user" });
    }
    await run(sbx, "git init -q && git add -A && git -c user.name=agent -c user.email=agent@example.com commit -qm start");
    const prompt = `${task} Approach: ${approach}`;
    await run(sbx, `claude -p ${JSON.stringify(prompt)} --model claude-opus-5-5 --dangerously-skip-permissions`, 240_000);
    // Judge each patch by running the tests yourself, not by what the agent says.
    const tests = (await run(sbx, "npm test")).stdout;
    const diff = (await run(sbx, "git diff")).stdout;
    return { n, passed: count(tests, "pass"), failed: count(tests, "fail"), diff };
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
const kept = results.find((r) => r.failed === 0 && r.passed > 0);
for (const r of results) {
  console.log(`Candidate ${r.n}: ${r.passed} passed, ${r.failed} failed, ${r === kept ? "kept" : "rejected"}`);
}
if (!kept) throw new Error("No candidate made every test pass");
console.log(`Kept the patch from candidate ${kept.n}:\n${kept.diff}`);
