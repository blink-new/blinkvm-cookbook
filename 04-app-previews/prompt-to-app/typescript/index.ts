import Anthropic from "@anthropic-ai/sdk";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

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
const messages: Anthropic.MessageParam[] = [{
  role: "user",
  content: "Build a tip calculator with an h1 of “Tip calculator”. " +
    "Start with a $96 bill, a 20% tip and 3 people. " +
    "Use a number input labeled “People”. " +
    "Show the per-person total in a single <output> as USD with a dollar sign and two decimals. " +
    "Recalculate on input. " +
    "Summarize the preview test in one sentence.",
}];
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

  const browser = await start("playwright");
  let proof: string;
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    await browser.files.write("/tmp/check.py", `import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    try:
        page.goto(os.environ["PREVIEW_URL"])
    except Exception:
        raise RuntimeError("Preview navigation failed") from None
    print(page.get_by_role("heading", name="Tip calculator", exact=True, level=1).inner_text())
    people = page.get_by_label("People", exact=True)
    total = page.locator("output")
    expect(people).to_have_value("3")
    expect(total).to_be_visible()
    expect(total).to_have_text("$38.40")
    print("3 people:", total.inner_text())
    people.fill("4")
    expect(people).to_have_value("4")
    expect(total).to_have_text("$28.80")
    expect(total).to_be_visible()
    print("4 people:", total.inner_text())
    browser.close()
`);
    url = new URL(await sbx.ports.previewUrl(5173));
    const result = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 60_000,
    });
    proof = result.stdout.trim();
    console.log("Browser read:", proof);
  } catch {
    // The command error can include the signed URL in its stderr.
    throw new Error("Chromium could not verify the tip calculator");
  } finally {
    await browser.kill();
  }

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
