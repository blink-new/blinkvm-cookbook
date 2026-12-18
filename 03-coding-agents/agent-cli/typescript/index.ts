import { readdirSync, readFileSync } from "node:fs";
import { CommandExitError, Sandbox } from "@blinkdotnew/blinkvm";

// Each key is a template with that agent's CLI installed; each command runs one task with no prompts.
const agents = {
  codex: `codex exec --dangerously-bypass-approvals-and-sandbox "$TASK"`,
  claude: `claude -p "$TASK" --dangerously-skip-permissions`,
  gemini: `gemini -p "$TASK" --yolo`,
  opencode: `opencode run -m anthropic/claude-opus-5-5 --auto "$TASK"`,
};
const agent: keyof typeof agents = "codex"; // change this one word to run another agent

const task = "The tests in this Node.js repository fail. Find the bug, fix it, and run `npm test` to check.";
const repo = "/home/user/repo";
// Pass on whichever model keys you have; a gateway's base URL goes with them.
const keys = ["OPENAI_API_KEY", "OPENAI_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "GEMINI_API_KEY"];
const envs = Object.fromEntries(keys.filter((k) => process.env[k]).map((k) => [k, process.env[k] as string]));

// Returns a command's result even when it exits non-zero, since failing tests are useful output.
async function run(sbx: Sandbox, command: string, timeoutMs = 60_000) {
  return sbx.commands.run(command, { cwd: repo, user: "user", envs: { TASK: task }, timeoutMs }).catch((e) => {
    if (e instanceof CommandExitError) return e;
    throw e;
  });
}
const count = (out: string, word: string) => out.match(new RegExp(`^# ${word} (\\d+)$`, "m"))?.[1];

const sbx = await Sandbox.create(agent, { envs, timeoutMs: 5 * 60_000 });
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
    // Codex takes a base URL only from a model provider entry in its config file.
    const baseUrl = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
    const config = `model_provider = "api"\n\n[model_providers.api]\nname = "OpenAI API"\nbase_url = "${baseUrl}"\nenv_key = "OPENAI_API_KEY"\nwire_api = "responses"\n`;
    await sbx.files.write("/home/user/.codex/config.toml", config, { user: "user" });
  }
  console.log(`Running ${agents[agent]}`);
  const result = await run(sbx, agents[agent], 240_000);
  console.log(`${agent} says: ${result.stdout.trim()}`);

  // Check the agent's work yourself instead of trusting its last message.
  const after = (await run(sbx, "npm test")).stdout;
  console.log(`Tests after: ${count(after, "pass")} passed, ${count(after, "fail")} failed`);
  console.log((await run(sbx, "git diff")).stdout);
} finally {
  await sbx.kill();
}
