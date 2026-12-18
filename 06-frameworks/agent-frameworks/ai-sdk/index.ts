import { openai } from "@ai-sdk/openai";
import { Sandbox } from "@blinkdotnew/blinkvm";
import { isStepCount, tool, ToolLoopAgent } from "ai";
import { z } from "zod";

const question = "Use Python to print the sum of the cents column in /tmp/sales.csv. " +
  "Reply with only the net sales in dollars as a decimal number.";
const sbx = await Sandbox.create("code-interpreter-v1", {
  allowInternetAccess: false,
  timeoutMs: 5 * 60_000,
});
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n");
  let cents: string | undefined;

  const runPython = tool({
    description: "Run a Python cell and return what it prints. Variables persist between cells.",
    inputSchema: z.object({ code: z.string() }),
    async execute({ code }) {
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      if (run.error) return `${run.error.name}: ${run.error.value}`;
      cents = run.logs.stdout.join("").trim();
      return cents;
    },
  });

  const agent = new ToolLoopAgent({
    model: openai("gpt-6.3-astra"),
    tools: { run_python: runPython },
    stopWhen: isStepCount(5),
  });
  const result = await agent.generate({ prompt: question });
  const answer = Number(result.text);
  if (cents !== "18750" || answer !== 187.50) {
    throw new Error(`Unexpected tool output ${cents} or answer ${answer}`);
  }
  console.log(`Sandbox prints: ${cents} cents`);
  console.log(`Agent: $${answer.toFixed(2)} in net sales`);
} finally {
  await sbx.kill();
}
