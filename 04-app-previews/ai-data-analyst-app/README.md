# Build an AI data analyst web app with Next.js

Ask Claude a question about a CSV and get a Next.js report with the answer, the Python behind it and a downloadable chart.

**Done when:** it prints `Search` with `3140` and verifies the answer, Python source, download link and original chart on the live report.

![A Next.js sales report shows Search leading five channels with $3,140 and offers the Python source and a chart download.](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s with the fixed model reply | under $0.001 | TypeScript | a BlinkVM key, an Anthropic key (optional, see below) |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview running for you to try for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- ai-data-analyst-app` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/ai-data-analyst-app
   ```

4. Run it:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### TypeScript: `typescript/index.ts`

`typescript/index.ts`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { load } from "cheerio";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000, allowInternetAccess: template === "nextjs" });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const client = new Anthropic();
const model = "claude-opus-5-5";
const question = process.argv[2] || "Which channel led sales?";
const tools: Anthropic.Tool[] = [{
  name: "analyze",
  description: "Run Python on /tmp/sales.csv (channel, sales in USD). Print the computed results and save a matplotlib chart to /tmp/chart.png.",
  input_schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
}];
const messages: Anthropic.MessageParam[] = [{
  role: "user", content: question + " Use analyze, then answer in one plain sentence.",
}];
const reply = await client.messages.create({
  model, messages, tools, max_tokens: 2048,
  tool_choice: { type: "tool", name: "analyze", disable_parallel_tool_use: true },
});
const call = reply.content.find(b => b.type === "tool_use");
if (!call || call.name !== "analyze") throw new Error("Expected an analysis tool call");
const { code } = call.input as { code: string };

const kernel = await start("code-interpreter-v1");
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

messages.push({ role: "assistant", content: reply.content });
messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: summary }] });
const result = await client.messages.create({ model, messages, tools, max_tokens: 512, tool_choice: { type: "none" } });
const answer = result.content.find(b => b.type === "text")?.text;
if (!answer) throw new Error("Expected a written answer");
console.log("Claude:", answer);

const sbx = await start("nextjs");
try {
  console.log(`Next.js sandbox ${sbx.sandboxId} is ready`);
  const app = "/home/user/app/src/app";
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
  const api = new URL(url);
  api.pathname = "/api/chart";
  // Next.js compiles new routes on the first request.
  const deadline = Date.now() + 60_000;
  for (;;) {
    let png;
    try {
      const response = await fetch(api, { signal: AbortSignal.timeout(20_000) });
      if (response.ok) png = Buffer.from(await response.arrayBuffer());
    } catch {
      // Retry without logging the signed URL from the network error.
    }
    if (png) {
      if (png.toString("hex", 0, 8) !== "89504e470d0a1a0a" || !chart.equals(png)) {
        throw new Error("The chart route did not return the original PNG");
      }
      console.log(`GET /api/chart returned the original PNG (${png.length} bytes)`);
      break;
    }
    if (Date.now() >= deadline) throw new Error("Next.js did not serve /api/chart");
    await sleep(1000);
  }

  // Fetch errors and their causes can include the signed URL.
  let page, html;
  try {
    page = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(60_000) });
    html = await page.text();
  } catch {
    throw new Error("Could not fetch the Next.js report");
  }
  if (page.status !== 200) throw new Error(`GET / returned HTTP ${page.status}`);
  // Read the rendered elements so Next.js's embedded JSON cannot satisfy the checks.
  const $ = load(html);
  if ($("article p").text().trim() !== answer.trim()) throw new Error("The report is missing Claude's answer");
  if ($("details pre").text().trim() !== code.trim()) throw new Error("The report is missing the Python source");
  if (!$('a[href="/api/chart"][download="chart.png"]').text().includes("Download chart")) {
    throw new Error("The report is missing the chart download link");
  }
  console.log("GET / returned HTTP 200 with the answer, Python source and chart download link");
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
```

`typescript/sales.csv`

```csv
channel,sales
Search,1350
Social,720
Partners,1240
Email,895
Direct,685
Search,1790
Partners,1060
Email,925
Social,520
Direct,295
```

`typescript/route.ts`

```ts
import { readFile } from "node:fs/promises";

export async function GET() {
  const chart = await readFile("/tmp/chart.png");
  return new Response(new Uint8Array(chart), { headers: { "Content-Type": "image/png" } });
}
```

`typescript/page.tsx`

```tsx
import report from "./report.json";

export default function Report() {
  return <main style={{ minHeight: "100vh", padding: "6vh 5vw", background: "#F3F5FA", color: "#192143" }}>
    <article style={{ maxWidth: 900, margin: "auto" }}>
      <strong style={{ color: "#414FC6", letterSpacing: 2, fontSize: 13 }}>SALES ANALYSIS / USD</strong>
      <h1 style={{ fontSize: "clamp(30px, 4vw, 44px)", margin: "12px 0" }}>{report.question}</h1>
      <p style={{ fontSize: 20, lineHeight: 1.5 }}>{report.answer}</p>
      <img src="/api/chart" alt={report.summary} style={{ width: "100%", borderRadius: 18, margin: "24px 0" }} />
      <a href="/api/chart" download="chart.png" style={{ float: "right", color: "#414FC6" }}>Download chart ↓</a>
      <details>
        <summary style={{ cursor: "pointer" }}>View Python</summary>
        <pre style={{ overflow: "auto", marginTop: 20 }}>{report.code}</pre>
      </details>
    </article>
  </main>;
}
```

## What you'll see

```text
Analysis sandbox h-b4d442872c61-f0e0c0ea3cb44920 is ready
channel
Direct       980
Social      1240
Email       1820
Partners    2300
Search      3140
Claude: Search led with $3,140 in sales, $840 ahead of Partners.
Next.js sandbox h-685c32e59929-18698443a79ce044 is ready
GET /api/chart returned the original PNG (30063 bytes)
GET / returned HTTP 200 with the answer, Python source and chart download link
Preview host: 3000-h-685c32e59929-18698443a79ce044.blinkvm.dev
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ.

## How it works

- `files.write` copies the sample CSV into a `code-interpreter-v1` sandbox with internet access disabled. `runCode` runs Claude’s Python there. The model receives the printed totals in a `tool_result`.
- `files.read` retrieves the chart. The script compares the PNG from `/api/chart` with the original byte for byte, then checks the rendered answer, Python source and download link on the Next.js page.
- With an Anthropic key, run `node index.ts "How much did each channel sell on average?"` to generate another report. Each run answers one question.
- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.

## Next steps

- [Let Claude or GPT run Python to answer questions and draw charts](../../02-code-interpreter/model-code-interpreter/)
- [Publish a Streamlit dashboard](../streamlit-dashboard/)

<details>
<summary>Copy a prompt for your coding agent</summary>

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

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
