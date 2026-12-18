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
