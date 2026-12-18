import { openai } from "@ai-sdk/openai";
import { Sandbox } from "@blinkdotnew/blinkvm";
import { isStepCount, tool, ToolLoopAgent } from "ai";
import { z } from "zod";

const sbx = await Sandbox.create("code-interpreter-v1", {
  allowInternetAccess: false,
  timeoutMs: 5 * 60_000,
});
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const runPython = tool({
    description: "Run a Python cell and return what it prints. Variables persist between cells.",
    inputSchema: z.object({ code: z.string() }),
    async execute({ code }) {
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      if (run.error) return `${run.error.name}: ${run.error.value}`;
      const output = run.logs.stdout.join("").trim();
      console.log(`Sandbox prints: ${output}`);
      return output;
    },
  });

  const agent = new ToolLoopAgent({
    model: openai("gpt-6.3-astra"),
    tools: { run_python: runPython },
    stopWhen: isStepCount(5),
  });
  const answer = await agent.generate({
    prompt: "Use two Python cells. First set times = [110, 120, 140, 130, 1000] in ms and print the mean. " +
      "Then reuse times, remove the slowest request and print the new mean. How much did the mean drop?",
  });
  console.log(`Agent: ${answer.text}`);
} finally {
  await sbx.kill();
}
