import { writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";
import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";

const openai = new OpenAI(); // reads OPENAI_API_KEY
const tools: OpenAI.Responses.Tool[] = [
  {
    type: "function",
    name: "run_python",
    description:
      "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. " +
      "matplotlib is installed: call plt.show() and the user gets the chart.",
    parameters: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
      additionalProperties: false,
    },
    strict: true,
  },
];
const question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth.";

// A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];
  let answered = false;
  let charted = false;
  for (let turn = 0; turn < 10 && !answered; turn++) {
    const response = await openai.responses.create({ model: "gpt-6.3-astra", input, tools });
    input.push(...toResponseInputItems(response.output));
    const calls = response.output.filter((item) => item.type === "function_call");
    if (calls.length === 0) {
      if (response.output_text.trim()) console.log(`GPT: ${response.output_text}`);
      answered = response.output_text.trim() !== "";
      break;
    }
    for (const call of calls) {
      const { code } = JSON.parse(call.arguments) as { code: string };
      console.log(`GPT runs:\n${code}`);
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      let output = run.error
        ? `${run.error.name}: ${run.error.value}`
        : [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
      console.log(`Sandbox prints: ${output}`);
      // A chart comes back as a base64 PNG result; save it to chart.png and tell the model it was saved there.
      for (const r of run.results) {
        if (!r.png) continue;
        const png = Buffer.from(r.png, "base64");
        writeFileSync("chart.png", png);
        console.log(`Saved the chart to chart.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
        output += "\n[The chart was saved as chart.png for the user.]";
        charted = true;
      }
      input.push({ type: "function_call_output", call_id: call.call_id, output });
    }
  }
  // The recipe promises an answer and a chart: fail loudly if either is missing.
  if (!answered) throw new Error("the model did not give a non-empty final answer within 10 turns");
  if (!charted) throw new Error("no chart came back, so chart.png was not written");
} finally {
  await sbx.kill();
}
