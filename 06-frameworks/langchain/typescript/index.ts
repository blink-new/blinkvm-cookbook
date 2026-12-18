import { BlinkVMSandbox } from "@blinkdotnew/langchain-blinkvm";
import { ChatOpenAI } from "@langchain/openai";
import { createDeepAgent } from "deepagents";

const sandbox = await BlinkVMSandbox.create({
  initialFiles: { "/tmp/stock.json": '{"notebooks": 27, "pens": 80}' },
  lifetime: 300,
  timeout: 30,
  allowInternetAccess: false,
});
try {
  console.log(`Sandbox ${sandbox.id} is ready`);
  const agent = createDeepAgent({
    model: new ChatOpenAI({ model: "gpt-6.3-astra" }),
    backend: sandbox,
    systemPrompt: "Run Python with the execute tool and python3.",
  });
  const question = "Use Python to read /tmp/stock.json. Print the number of notebooks to order to reach 40 in stock.";
  const result = await agent.invoke({ messages: [{ role: "user", content: question }] });
  for (const message of result.messages) {
    if (message.type === "tool" && message.name === "execute") {
      console.log(`Sandbox prints: ${message.text.trim()}`);
    }
  }
  console.log(`Agent: ${result.messages.at(-1)?.text}`);
} finally {
  await sandbox.close();
}
