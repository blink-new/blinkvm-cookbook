import { BlinkVMSandbox } from "@blinkdotnew/langchain-blinkvm";
import { ChatOpenAI } from "@langchain/openai";
import { createDeepAgent } from "deepagents";

const question = "Use Python to print the sum of the cents column in /tmp/sales.csv. " +
  "Reply with only the net sales in dollars as a decimal number.";
const sandbox = await BlinkVMSandbox.create({
  initialFiles: { "/tmp/sales.csv": "cents\n12000\n4500\n3750\n-1500\n" },
  lifetime: 300,
  timeout: 30,
  allowInternetAccess: false,
});
try {
  console.log(`Sandbox ${sandbox.id} is ready`);
  let cents: string | undefined;

  const agent = createDeepAgent({
    model: new ChatOpenAI({ model: "gpt-6.3-astra" }),
    backend: sandbox,
    systemPrompt: "Run Python with the execute tool and python3.",
  });
  const result = await agent.invoke({ messages: [{ role: "user", content: question }] });
  for (const message of result.messages) {
    if (message.type === "tool" && message.name === "execute") {
      cents = message.text.trim().split("\n")[0];
    }
  }
  const answer = Number(result.messages.at(-1)?.text);
  if (cents !== "18750" || answer !== 187.50) {
    throw new Error(`Unexpected tool output ${cents} or answer ${answer}`);
  }
  console.log(`Sandbox prints: ${cents} cents`);
  console.log(`Agent: $${answer.toFixed(2)} in net sales`);
} finally {
  await sandbox.close();
}
