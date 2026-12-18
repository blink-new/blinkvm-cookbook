import { Sandbox } from "@blinkdotnew/blinkvm";
import { Agent, Runner, tool } from "@openai/agents";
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
    name: "run_python",
    description: "Run Python in a sandbox and return what it prints.",
    parameters: z.object({ code: z.string() }),
    async execute({ code }) {
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      if (run.error) return `${run.error.name}: ${run.error.value}`;
      cents = run.logs.stdout.join("").trim();
      return cents;
    },
  });

  const agent = new Agent({ name: "Analyst", model: "gpt-6.3-astra", tools: [runPython] });
  const runner = new Runner({ tracingDisabled: true });
  const result = await runner.run(agent, question, { maxTurns: 5 });
  const answer = Number(result.finalOutput);
  if (cents !== "18750" || answer !== 187.50) {
    throw new Error(`Unexpected tool output ${cents} or answer ${answer}`);
  }
  console.log(`Sandbox prints: ${cents} cents`);
  console.log(`Agent: $${answer.toFixed(2)} in net sales`);
} finally {
  await sbx.kill();
}
