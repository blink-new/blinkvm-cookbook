# Give an AI SDK agent a sandbox tool

Use Vercel AI SDK 7 to run two Python cells in one sandbox and compare the average request time before and after removing the slowest request.

**Done when:** the sandbox prints `300` and `125` and the agent reports a drop of `175 ms`.

![The average fell from 300 ms to 125 ms, a drop of 175 ms. AI SDK tool calls ran in the sandbox](assets/card.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 1 s with the fixed model reply | under $0.001 | TypeScript | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- vercel-ai-sdk` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/vercel-ai-sdk
   ```

4. Run it:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### TypeScript: `typescript/index.ts`

```ts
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
```

## What you'll see

```text
Sandbox h-f1f4f3d671c1-f0e0c0f7b4c310c0 is ready
Sandbox prints: 300
Sandbox prints: 125
Agent: The average fell from 300 ms to 125 ms, a drop of 175 ms.
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ.

## How it works

- `tool()` defines a Python cell with one string input. Its `execute` function sends the code to `runCode()` and returns the output to the model.
- Both calls use the same `code-interpreter-v1` sandbox. The second cell can read the `times` list that the first cell created.
- `ToolLoopAgent.generate()` continues after each tool result until it gets a text answer or reaches the `isStepCount(5)` limit.

## Next steps

- [Give an OpenAI Agents SDK agent a sandbox tool](../openai-agents/)
- [Run Python in a stateful kernel](https://blinkvm.dev/docs/sandboxes/templates/code-interpreter/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Give an AI SDK agent a sandbox tool" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/vercel-ai-sdk/typescript
3. npm install && node index.ts
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- vercel-ai-sdk
4. Done when: the sandbox prints `300` and `125` and the agent reports a drop of `175 ms`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
