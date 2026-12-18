# Turn a prompt into a running web app with a live preview

Ask Claude to build a React tip calculator, check the bill split in Chromium and share the running app with a signed link.

**Done when:** Chromium changes **People** from 3 to 4 and the script prints `3 people: $38.40`, `4 people: $28.80` and the preview host.

![The React tip calculator splits a $96 bill with a 20% tip between three people at $38.40 each.](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 8–10 s plus the model's own time | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the signed preview link live for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/prompt-to-app
   ```

4. Run the TypeScript variant (Node 22.18 or later, runs in about 8 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, ANTHROPIC_API_KEY, runs in about 10 s): `cd python && uv run main.py`

   No model key? From the cookbook root, `npm run recipe -- prompt-to-app:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `typescript`, `python`; `npm run recipe -- prompt-to-app` runs them all.

   That run checks the result automatically and then deletes the sandbox; with your own key, the program keeps the preview open for you.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Turn a prompt into a running web app with a live preview" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/prompt-to-app/typescript
   3. npm install && node index.ts
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- prompt-to-app:typescript
   4. Done when: Chromium changes **People** from 3 to 4 and the script prints `3 people: $38.40`, `4 people: $28.80` and the preview host.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";
import { checkPreview } from "./check.ts";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const client = new Anthropic();
const model = "claude-opus-5-5";
const tools: Anthropic.Tool[] = [{
  name: "preview",
  description: "Preview a complete src/App.tsx with a default export. Use only React and inline styles or CSS in a style tag.",
  input_schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
}];
const prompt = `Build a tip calculator with an h1 of “Tip calculator”. Start at $96, 20% and 3 people.
Use a number input labeled “People”. Recalculate on input. Show the per-person total
in a single <output> with a dollar sign and two decimals. Summarize the test in one sentence.`;
const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
const reply = await client.messages.create({
  model, tools, messages, max_tokens: 4096,
  tool_choice: { type: "tool", name: "preview", disable_parallel_tool_use: true },
});
const call = reply.content.find(b => b.type === "tool_use");
if (!call || call.name !== "preview") throw new Error("Expected a preview tool call");

const sbx = await start("vite-react");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/src/App.tsx", (call.input as { code: string }).code);

  let url: URL;
  try {
    url = new URL(await sbx.ports.previewUrl(5173));
  } catch {
    throw new Error("Could not create the preview link");
  }
  const proof = await checkPreview(url, start);
  console.log("Browser read:", proof);

  messages.push({ role: "assistant", content: reply.content });
  messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: proof }] });
  const answer = await client.messages.create({ model, tools, messages, max_tokens: 512, tool_choice: { type: "none" } });
  for (const b of answer.content) if (b.type === "text") console.log("Claude:", b.text);
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
```

Also used: [`typescript/check.ts`](typescript/check.ts), [`browser.py`](browser.py).

The other variant:

- **Python**: [`python/main.py`](python/main.py), [`python/check.py`](python/check.py), [`browser.py`](browser.py)

## What you'll see

```text
Sandbox h-8640472b76d0-cacd9bf6a644cf84 is ready
Browser sandbox h-e67a09daf5ce-0df2387c7b19c537 is ready
Browser read: Tip calculator
3 people: $38.40
4 people: $28.80
Claude: Changing People from 3 to 4 reduced the cost per person from $38.40 to $28.80.
Preview host: 5173-h-8640472b76d0-cacd9bf6a644cf84.blinkvm.dev
```

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- Claude calls `preview` with a React component. `files.write` replaces `src/App.tsx` in a running `vite-react` sandbox. `ports.previewUrl` (Python `ports.preview_url`) signs the link.
- In a `playwright` sandbox, Chromium changes **People** from 3 to 4. The script sends the heading and both totals back to Claude as a `tool_result`.
- With only a BlinkVM key, run `npm run recipe -- prompt-to-app` from the cookbook root. A fixed Claude reply supplies the component for the same live preview and Chromium test in both languages.

<details><summary>More details</summary>

- The same preview code works with `nextjs` or `vue`. For Next.js, request a client component for `src/app/page.tsx` and use port 3000. For Vue, request `src/App.vue` and keep port 5173.

</details>

## Next steps

- [Build an AI data analyst web app with Next.js](../ai-data-analyst-app/)
- [Let Claude or GPT run Python to answer questions and draw charts](../../02-code-interpreter/model-code-interpreter/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
