import OpenAI from "openai";
import { Sandbox } from "@blinkdotnew/blinkvm";
import { openFormDesktop } from "../desktop.ts";

const openai = new OpenAI(); // reads OPENAI_API_KEY
const task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan.";
const expected: Record<string, string> = { name: "Ada Lovelace", email: "ada@example.com", plan: "Team" };

// An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  // Starts the sign-up form in Chrome; ../desktop.ts runs each action with xdotool and takes screenshots.
  const desktop = await openFormDesktop(sbx);

  // The whole conversation goes back to the model each turn.
  const input: any[] = [{ role: "user", content: task }];
  for (let turn = 0; turn < 30; turn++) {
    const response = await openai.responses.create({ model: "gpt-6.2-sol", tools: [{ type: "computer" }], input });
    input.push(...response.output);
    const call: any = response.output.find((item) => item.type === "computer_call");
    if (!call) {
      console.log(`Model: ${response.output_text}`);
      break;
    }
    if (call.pending_safety_checks?.length) throw new Error(`the model asks for a human check: ${JSON.stringify(call.pending_safety_checks)}`);
    // A call holds a batch of actions in order; older models send a single `action`.
    for (const action of call.actions ?? [call.action]) {
      console.log(`Model: ${JSON.stringify(action)}`);
      await desktop.openai(action);
    }
    const image = (await desktop.screenshot()).toString("base64");
    input.push({
      type: "computer_call_output",
      call_id: call.call_id,
      output: { type: "computer_screenshot", image_url: `data:image/png;base64,${image}`, detail: "original" },
    });
  }

  // Check what the form's server saved, not what the model says it did.
  const saved = await desktop.submission();
  console.log(await desktop.saveScreenshots());
  for (const [field, want] of Object.entries(expected)) {
    if (saved[field] !== want) throw new Error(`The form saved ${field}=${JSON.stringify(saved[field])}, expected ${JSON.stringify(want)}`);
  }
  console.log(`Form saved: name=${saved.name}, email=${saved.email}, plan=${saved.plan} (all three match)`);
} finally {
  await sbx.kill();
}
