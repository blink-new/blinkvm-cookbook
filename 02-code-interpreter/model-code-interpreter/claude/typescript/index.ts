import { writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const tools: Anthropic.Tool[] = [
  {
    name: "run_python",
    description:
      "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. " +
      "matplotlib is installed: call plt.show() and the user gets the chart.",
    input_schema: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
    },
  },
];
const question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth.";

// A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
  let answered = false;
  let charted = false;
  for (let turn = 0; turn < 10 && !answered; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4096,
      tools,
      messages,
    });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      const text = reply.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
      if (text) console.log(`Claude: ${text}`);
      answered = text !== "";
      break;
    }
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      const { code } = call.input as { code: string };
      console.log(`Claude runs:\n${code}`);
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      let output = run.error
        ? `${run.error.name}: ${run.error.value}`
        : [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
      console.log(`Sandbox prints: ${output}`);
      // A chart comes back as a base64 PNG result; save it to chart.png and tell Claude it was saved there.
      for (const r of run.results) {
        if (!r.png) continue;
        const png = Buffer.from(r.png, "base64");
        writeFileSync("chart.png", png);
        console.log(`Saved the chart to chart.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
        output += "\n[The chart was saved as chart.png for the user.]";
        charted = true;
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: output, is_error: Boolean(run.error) });
    }
    messages.push({ role: "user", content: results });
  }
  // The recipe promises an answer and a chart: fail loudly if either is missing.
  if (!answered) throw new Error("Claude did not give a non-empty final answer within 10 turns");
  if (!charted) throw new Error("no chart came back, so chart.png was not written");
} finally {
  await sbx.kill();
}
