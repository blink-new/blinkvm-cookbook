#!/usr/bin/env node
// Takes a screenshot of a web page with Chromium in a BlinkVM sandbox, for a recipe's picture.
//
//   node scripts/screenshot.mjs <url> <out.png> [--width 1280] [--height 800] [--wait-for "<text>"] [--full]
//
// The page can be a sandbox's signed preview URL. Needs BLINK_SANDBOX_API_KEY; run `npm install` in the repo root first.
import { writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

const [url, out, ...rest] = process.argv.slice(2);
if (!url || !out) {
  console.error('Usage: node scripts/screenshot.mjs <url> <out.png> [--width 1280] [--height 800] [--wait-for "text"] [--full]');
  process.exit(2);
}
const opt = (name, fallback) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : fallback;
};
const width = Number(opt("--width", 1280));
const height = Number(opt("--height", 800));
const waitFor = opt("--wait-for", "");
const full = rest.includes("--full");

const script = `
import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        page = await b.new_page(viewport={"width": ${width}, "height": ${height}}, device_scale_factor=2)
        await page.goto(${JSON.stringify(url)}, wait_until="networkidle", timeout=60000)
        ${waitFor ? `await page.get_by_text(${JSON.stringify(waitFor)}).first.wait_for(timeout=60000)` : "pass"}
        await page.wait_for_timeout(500)
        await page.screenshot(path="/tmp/shot.png", full_page=${full ? "True" : "False"})
        await b.close()
asyncio.run(main())
`;

const sbx = await Sandbox.create("playwright", { timeoutMs: 5 * 60_000 });
try {
  await sbx.files.write("/tmp/shot.py", script);
  const run = await sbx.commands.run("python3 /tmp/shot.py", { timeoutMs: 120_000 });
  if (run.exitCode !== 0) throw new Error(run.stderr || run.stdout);
  const png = await sbx.files.read("/tmp/shot.png", { format: "bytes" });
  writeFileSync(out, png);
  console.log(`Saved ${out} (${png.length} bytes)`);
} finally {
  await sbx.kill();
}
