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
