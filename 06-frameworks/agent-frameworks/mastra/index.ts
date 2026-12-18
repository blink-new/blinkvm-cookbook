import { openai } from "@ai-sdk/openai";
import { BlinkVMSandbox } from "@blinkdotnew/blinkvm-mastra";
import { Agent } from "@mastra/core/agent";
import { Workspace } from "@mastra/core/workspace";

const question = "Use Python to print the sum of the cents column in /tmp/sales.csv. " +
  "Reply with only the net sales in dollars as a decimal number.";
const sandbox = new BlinkVMSandbox({
  lifetimeMs: 5 * 60_000,
  timeout: 30_000,
  allowInternetAccess: false,
});
try {
  await sandbox.start();
  console.log(`Sandbox ${sandbox.sandboxId} is ready`);
  await sandbox.blinkvm.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n");

  const agent = new Agent({
    id: "sales-analyst",
    name: "Sales analyst",
    instructions: "Run python3 with the workspace command tool.",
    model: openai("gpt-6.3-astra"),
    workspace: new Workspace({ sandbox }),
  });
  const result = await agent.generate(question, { maxSteps: 5 });
  const command = result.toolResults.findLast(({ payload }) =>
    payload.toolName === "mastra_workspace_execute_command",
  );
  const cents = String(command?.payload.result).trim();
  const answer = Number(result.text);
  if (cents !== "18750" || answer !== 187.50) {
    throw new Error(`Unexpected tool output ${cents} or answer ${answer}`);
  }
  console.log(`Sandbox prints: ${cents} cents`);
  console.log(`Agent: $${answer.toFixed(2)} in net sales`);
} finally {
  await sandbox.destroy();
}
