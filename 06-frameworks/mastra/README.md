# Give a Mastra agent a BlinkVM workspace

Have a Mastra agent count HTTP responses by status code in a sandbox, then read the report it saved before deleting the workspace.

**Done when:** the saved report shows `200 4`, `404 2` and `503 1` and the agent reports three failed requests.

![The saved report counts 4 responses with status 200, 2 with 404 and 1 with 503. The Mastra agent answered: Three requests failed. Two returned 404 and one returned 503.](assets/card.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 s plus the model's own time | under $0.001 | TypeScript | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- mastra` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/mastra
   ```

4. Run it (Node 22.18 or later):

   ```sh
   cd typescript && npm install && node index.ts
   ```

## The code

### TypeScript: `typescript/index.ts`

```ts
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
```

## What you'll see

```text
Sandbox h-962faaabee08-f0e0c09c0a76dac0 is ready
Saved report:
200 4
404 2
503 1
Agent: Three requests failed. Two returned 404 and one returned 503.
```

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ.

## How it works

- `BlinkVMSandbox.start()` boots the workspace. `sandbox.blinkvm.files.write()` puts a seven-line log in the sandbox.
- `new Workspace({ sandbox })` gives the agent Mastra’s `mastra_workspace_execute_command` tool. The shell command prints the counts and saves a copy in `counts.txt`.
- `files.read()` retrieves the report directly from the sandbox. `destroy()` deletes the sandbox and its files.

## Next steps

- [Give your agent framework a sandbox tool](../agent-frameworks/)
- [Connect an MCP client to BlinkVM](../mcp-server/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Give a Mastra agent a BlinkVM workspace" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/mastra/typescript
3. npm install && node index.ts
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- mastra
4. Done when: the saved report shows `200 4`, `404 2` and `503 1` and the agent reports three failed requests.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
