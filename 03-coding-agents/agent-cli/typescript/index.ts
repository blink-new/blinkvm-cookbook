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
