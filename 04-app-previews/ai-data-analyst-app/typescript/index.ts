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
