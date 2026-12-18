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
