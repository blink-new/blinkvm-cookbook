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
