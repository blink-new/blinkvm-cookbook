# Build an AI data analyst web app with Next.js

Ask Claude a question about a CSV and get a Next.js report with the answer, the Python behind it and a downloadable chart.

**Done when:** it prints `Search` with `3140` and verifies the answer, Python source, download link and original chart on the live report.

![A Next.js sales report shows Search leading five channels with $3,140 and offers the Python source and a chart download.](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 10 s plus the model's own time | under $0.001 | TypeScript | a BlinkVM key, an Anthropic key (optional, see below) |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview running for you to try for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/ai-data-analyst-app
   ```

4. Run it (Node 22.18 or later):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   No model key? From the cookbook root, `npm run recipe -- ai-data-analyst-app` runs it with the fixed reply CI uses.

   That run checks the result automatically and then deletes the sandbox; with your own key, the program keeps the preview open for you.

   <details><summary>More ways to run it</summary>

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Build an AI data analyst web app with Next.js" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/ai-data-analyst-app/typescript
   3. npm install && node index.ts
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- ai-data-analyst-app
   4. Done when: it prints `Search` with `3140` and verifies the answer, Python source, download link and original chart on the live report.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";
import { askClaude } from "./analyst.ts";
import { checkReport } from "./check.ts";

// The first start of a template can return 503 while it warms up.
async function start(template: string, { allowInternetAccess = true } = {}) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000, allowInternetAccess });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const question = process.argv[2] || "Which channel led sales?";
const { code, summarize } = await askClaude(question);
const kernel = await start("code-interpreter-v1", { allowInternetAccess: false });
let summary: string, chart: Buffer;
try {
  console.log(`Analysis sandbox ${kernel.sandboxId} is ready`);
  await kernel.files.write("/tmp/sales.csv", await readFile(new URL("sales.csv", import.meta.url)));
  const run = await kernel.runCode(code, { timeoutMs: 30_000 });
  if (run.error) throw new Error(run.error.value);
  summary = run.logs.stdout.join("").trim();
  console.log(summary);
  chart = Buffer.from(await kernel.files.read("/tmp/chart.png", { format: "bytes" }));
} finally {
  await kernel.kill();
}

const answer = await summarize(summary);
console.log("Claude:", answer);

const sbx = await start("nextjs");
try {
  console.log(`Next.js sandbox ${sbx.sandboxId} is ready`);
  const app = "/home/user/app/src/app";
  await sbx.files.write("/home/user/app/next.config.ts", "export default { devIndicators: false };");
  await sbx.files.write("/tmp/chart.png", chart);
  await sbx.files.write(app + "/report.json", JSON.stringify({ question, answer, summary, code }));
  await sbx.files.write(app + "/api/chart/route.ts", await readFile(new URL("route.ts", import.meta.url)));
  await sbx.files.write(app + "/page.tsx", await readFile(new URL("page.tsx", import.meta.url)));

  let url: URL;
  try {
    url = new URL(await sbx.ports.previewUrl(3000));
  } catch {
    throw new Error("Could not create the Next.js preview link");
  }
  await checkReport(url, chart, answer, code);
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
```

Also used: [`typescript/analyst.ts`](typescript/analyst.ts), [`typescript/sales.csv`](typescript/sales.csv), [`typescript/route.ts`](typescript/route.ts), [`typescript/page.tsx`](typescript/page.tsx), [`typescript/check.ts`](typescript/check.ts).

## What you'll see

```text
Analysis sandbox h-6d76fd5e24ee-f0e0c03960aee850 is ready
channel
Direct       980
Social      1240
Email       1820
Partners    2300
Search      3140
Claude: Search led with $3,140 in sales, $840 ahead of Partners.
Next.js sandbox h-a249d984c2f5-4c8a3467a41fbe89 is ready
GET /api/chart returned the original PNG (30063 bytes)
GET / returned HTTP 200 with the answer, Python source and chart download link
Preview host: 3000-h-a249d984c2f5-4c8a3467a41fbe89.blinkvm.dev
```

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- `files.write` copies the sample CSV into a `code-interpreter-v1` sandbox with internet access disabled. `runCode` runs Claude’s Python there. The model receives the printed totals in a `tool_result`.
- `files.read` retrieves the chart. The script compares the PNG from `/api/chart` with the original byte for byte, then checks the rendered answer, Python source and download link on the Next.js page.
- With an Anthropic key, run `node index.ts "How much did each channel sell on average?"` to generate another report. Each run answers one question.

<details><summary>More details</summary>

- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.

</details>

## Next steps

- [Let Claude or GPT run Python to answer questions and draw charts](../../02-code-interpreter/model-code-interpreter/)
- [Publish a Streamlit dashboard](../streamlit-dashboard/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
