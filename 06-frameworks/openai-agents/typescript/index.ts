import { Sandbox } from "@blinkdotnew/blinkvm";
import { Agent, Runner, tool } from "@openai/agents";
import { z } from "zod";

const sbx = await Sandbox.create("code-interpreter-v1", {
  allowInternetAccess: false,
  timeoutMs: 5 * 60_000,
});
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n");

  const runPython = tool({
    name: "run_python",
    description: "Run Python in a sandbox and return what it prints.",
    parameters: z.object({ code: z.string() }),
    async execute({ code }) {
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      if (run.error) return `${run.error.name}: ${run.error.value}`;
      const output = run.logs.stdout.join("").trim();
      console.log(`Sandbox prints: ${output}`);
      return output;
    },
  });

  const agent = new Agent({ name: "Analyst", model: "gpt-6.3-astra", tools: [runPython] });
  const runner = new Runner({ tracingDisabled: true });
  const question = "Use run_python to print the sum of the cents column in /tmp/sales.csv. Report net sales in dollars.";
  const result = await runner.run(agent, question, { maxTurns: 5 });
  console.log(`Agent: ${result.finalOutput}`);
} finally {
  await sbx.kill();
}
