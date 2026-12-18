import Anthropic from "@anthropic-ai/sdk";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";
import { checkPreview } from "./check.ts";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const client = new Anthropic();
const model = "claude-opus-5-5";
const tools: Anthropic.Tool[] = [{
  name: "preview",
  description: "Preview a complete src/App.tsx with a default export. Use only React and inline styles or CSS in a style tag.",
  input_schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
}];
const prompt = `Build a tip calculator with an h1 of “Tip calculator”. Start at $96, 20% and 3 people.
Use a number input labeled “People”. Recalculate on input. Show the per-person total
in a single <output> with a dollar sign and two decimals. Summarize the test in one sentence.`;
const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
const reply = await client.messages.create({
  model, tools, messages, max_tokens: 4096,
  tool_choice: { type: "tool", name: "preview", disable_parallel_tool_use: true },
});
const call = reply.content.find(b => b.type === "tool_use");
if (!call || call.name !== "preview") throw new Error("Expected a preview tool call");

const sbx = await start("vite-react");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/src/App.tsx", (call.input as { code: string }).code);

  let url: URL;
  try {
    url = new URL(await sbx.ports.previewUrl(5173));
  } catch {
    throw new Error("Could not create the preview link");
  }
  const proof = await checkPreview(url, start);
  console.log("Browser read:", proof);

  messages.push({ role: "assistant", content: reply.content });
  messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: proof }] });
  const answer = await client.messages.create({ model, tools, messages, max_tokens: 512, tool_choice: { type: "none" } });
  for (const b of answer.content) if (b.type === "text") console.log("Claude:", b.text);
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
