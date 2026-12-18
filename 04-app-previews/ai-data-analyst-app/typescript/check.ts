import { load } from "cheerio";
import { setTimeout as sleep } from "node:timers/promises";

export async function checkReport(url: URL, chart: Buffer, answer: string, code: string) {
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
}
