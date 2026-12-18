import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { Sandbox } from "@blinkdotnew/blinkvm";

// A small shop page that renders its products with JavaScript, served from the sandbox itself.
const shop = new URL("../shop/", import.meta.url);
const expected = JSON.parse(readFileSync(new URL("products.json", shop), "utf8"));

// Chromium and Playwright come with the template; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("playwright", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  for (const file of ["index.html", "products.json"]) {
    await sbx.files.write(`/home/user/shop/${file}`, readFileSync(new URL(file, shop)));
  }
  await sbx.commands.run("python3 -m http.server 8000 --directory /home/user/shop", { background: true });
  console.log("Serving the shop page on port 8000");

  await sbx.files.write("/home/user/scrape.cjs", readFileSync(new URL("scrape.cjs", import.meta.url)));
  const run = await sbx.commands.run("node scrape.cjs", { cwd: "/home/user", timeoutMs: 120_000 });
  console.log(run.stdout.trim());

  const png = await sbx.files.read("/home/user/page.png", { format: "bytes" });
  const rows = JSON.parse(await sbx.files.read("/home/user/rows.json"));
  writeFileSync("page.png", png);
  writeFileSync("rows.json", JSON.stringify(rows, null, 2));
  console.log(`Saved page.png (${Math.round(png.length / 1024)} KB) and rows.json`);
  for (const r of rows) console.log(`  ${r.name.padEnd(20)} $${r.price.toFixed(2).padStart(6)}  ${r.stock}`);

  if (!isDeepStrictEqual(rows, expected)) throw new Error("the scraped rows differ from shop/products.json");
  console.log(`All ${rows.length} rows equal shop/products.json`);
} finally {
  await sbx.kill();
}
