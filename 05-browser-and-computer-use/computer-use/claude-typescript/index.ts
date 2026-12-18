import Anthropic from "@anthropic-ai/sdk";
import { Sandbox } from "@blinkdotnew/blinkvm";
import { openFormDesktop } from "../desktop.ts";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan.";
const expected: Record<string, string> = { name: "Ada Lovelace", email: "ada@example.com", plan: "Team" };

// An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  // Starts the sign-up form in Chrome; ../desktop.ts runs each action with xdotool and takes screenshots.
  const desktop = await openFormDesktop(sbx);

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];
  for (let turn = 0; turn < 30; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      // Zoom needs image cropping this executor does not do, so it is turned off.
      tools: [{ type: "computer_toolset_20260801", configs: { zoom: { enabled: false } } }],
      messages,
    });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b) => b.type === "tool_use");
    if (calls.length === 0) {
      for (const b of reply.content) if (b.type === "text") console.log(`Claude: ${b.text}`);
      break;
    }
    // Run the turn's actions in order. Each gets one result, echoing toolset_name; after a failure the rest are skipped.
    const results: Anthropic.ToolResultBlockParam[] = [];
    let failed = false;
    for (const call of calls) {
      const result = { type: "tool_result" as const, tool_use_id: call.id, toolset_name: "computer" };
      if (failed) {
        results.push({ ...result, content: "Not executed: an earlier computer action in this turn failed.", is_error: true });
        continue;
      }
      console.log(`Claude: ${call.name} ${JSON.stringify(call.input)}`);
      try {
        results.push({ ...result, content: await desktop.claude(call.name, call.input) });
      } catch (e) {
        failed = true;
        results.push({ ...result, content: `Error: ${(e as Error).message}`, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }

  // Check what the form's server saved, not what Claude says it did.
  const saved = await desktop.submission();
  console.log(await desktop.saveScreenshots());
  for (const [field, want] of Object.entries(expected)) {
    if (saved[field] !== want) throw new Error(`The form saved ${field}=${JSON.stringify(saved[field])}, expected ${JSON.stringify(want)}`);
  }
  console.log(`Form saved: name=${saved.name}, email=${saved.email}, plan=${saved.plan} (all three match)`);
} finally {
  await sbx.kill();
}
