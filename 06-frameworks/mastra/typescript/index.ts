import { openai } from "@ai-sdk/openai";
import { BlinkVMSandbox } from "@blinkdotnew/blinkvm-mastra";
import { Agent } from "@mastra/core/agent";
import { Workspace } from "@mastra/core/workspace";

const sandbox = new BlinkVMSandbox({
  lifetimeMs: 5 * 60_000,
  timeout: 30_000,
  allowInternetAccess: false,
});
try {
  await sandbox.start();
  console.log(`Sandbox ${sandbox.sandboxId} is ready`);
  const files = sandbox.blinkvm.files;
  await files.write("/home/user/requests.log", "200\n404\n200\n503\n404\n200\n200\n");

  const agent = new Agent({
    id: "log-analyst",
    name: "Log analyst",
    instructions: "Use a shell command in the workspace to analyze logs.",
    model: openai("gpt-6.3-astra"),
    workspace: new Workspace({ sandbox }),
  });
  const result = await agent.generate(
    "Count each HTTP status in /home/user/requests.log. Print one 'status count' pair per line, " +
    "most frequent first, and save the same output to /home/user/counts.txt. How many requests failed?",
    { maxSteps: 5 },
  );
  const report = await files.read("/home/user/counts.txt");
  console.log(`Saved report:\n${report.trim()}`);
  console.log(`Agent: ${result.text}`);
} finally {
  await sandbox.destroy();
}
