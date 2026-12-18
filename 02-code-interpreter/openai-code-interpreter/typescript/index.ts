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
      "numpy and matplotlib are installed: call plt.show() and the user gets the chart.",
    parameters: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
      additionalProperties: false,
    },
    strict: true,
  },
];
const question = "How many primes are there below 1,000,000? Chart how many fall in each block of 100,000.";

// A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];
  for (let turn = 0; turn < 10; turn++) {
    const response = await openai.responses.create({ model: "gpt-6.3-astra", input, tools });
    input.push(...toResponseInputItems(response.output));
    const calls = response.output.filter((item) => item.type === "function_call");
    if (calls.length === 0) {
      console.log(`Model: ${response.output_text}`);
      break;
    }
    for (const call of calls) {
      const { code } = JSON.parse(call.arguments) as { code: string };
      console.log(`Model runs:\n${code}`);
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      let output = run.error
        ? `${run.error.name}: ${run.error.value}`
        : [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
      console.log(`Sandbox prints: ${output}`);
      // A chart comes back as a base64 PNG result; save it here and tell the model it was shown.
      for (const r of run.results) {
        if (!r.png) continue;
        const png = Buffer.from(r.png, "base64");
        writeFileSync("chart.png", png);
        console.log(`Saved the chart to chart.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
        output += "\n[The chart was shown to the user.]";
      }
      input.push({ type: "function_call_output", call_id: call.call_id, output });
    }
  }
} finally {
  await sbx.kill();
}
