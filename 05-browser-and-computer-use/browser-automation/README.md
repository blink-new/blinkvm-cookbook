# Screenshot and scrape a web page with Playwright, get PNG and JSON back

Headless Chromium in a sandbox loads a page that renders with JavaScript, saves a screenshot and extracts every product into JSON.

**Done when:** it saves `page.png` and `rows.json` and prints `All 6 rows equal shop/products.json`.

![The Field Supply Co. shop page as headless Chromium rendered it in the sandbox: six product cards with names, prices and stock](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 5 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/browser-automation/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/browser-automation/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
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
```

### TypeScript: `typescript/scrape.cjs`

```ts
// Runs inside the sandbox with the Playwright the template ships.
const { chromium } = require("playwright");
const { writeFileSync } = require("node:fs");

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 640 }, deviceScaleFactor: 2 });
  // The web server started a moment ago; retry until it answers.
  for (let i = 0; ; i++) {
    try {
      await page.goto("http://localhost:8000/");
      break;
    } catch (e) {
      if (i === 50) throw e;
      await page.waitForTimeout(200);
    }
  }
  await page.locator(".product").first().waitFor();
  await page.screenshot({ path: "/home/user/page.png" });
  const rows = await page.locator(".product").evaluateAll((cards) =>
    cards.map((card) => ({
      name: card.querySelector(".name").textContent.trim(),
      price: Number(card.querySelector(".price").textContent.replace("$", "")),
      stock: card.querySelector(".stock").textContent.trim(),
    })),
  );
  writeFileSync("/home/user/rows.json", JSON.stringify(rows, null, 2));
  console.log(`Chromium loaded "${await page.title()}" and found ${rows.length} products`);
  await browser.close();
})();
```

Also in `typescript/`: [`../shop/index.html`](typescript/../shop/index.html), [`../shop/products.json`](typescript/../shop/products.json).

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import json
from pathlib import Path

from blinkvm import Sandbox

# A small shop page that renders its products with JavaScript, served from the sandbox itself.
here = Path(__file__).parent
shop = here.parent / "shop"
expected = json.loads((shop / "products.json").read_text())

# Chromium and Playwright come with the template; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("playwright", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    for name in ["index.html", "products.json"]:
        sbx.files.write(f"/home/user/shop/{name}", (shop / name).read_bytes())
    sbx.commands.run("python3 -m http.server 8000 --directory /home/user/shop", background=True)
    print("Serving the shop page on port 8000")

    sbx.files.write("/home/user/scrape.py", (here / "scrape.py").read_text())
    run = sbx.commands.run("python3 scrape.py", cwd="/home/user", timeout=120)
    print(run.stdout.strip())

    png = sbx.files.read("/home/user/page.png", format="bytes")
    rows = json.loads(sbx.files.read("/home/user/rows.json"))
    Path("page.png").write_bytes(png)
    Path("rows.json").write_text(json.dumps(rows, indent=2))
    print(f"Saved page.png ({round(len(png) / 1024)} KB) and rows.json")
    for r in rows:
        print(f"  {r['name']:<20} ${r['price']:>6.2f}  {r['stock']}")

    if rows != expected:
        raise SystemExit("the scraped rows differ from shop/products.json")
    print(f"All {len(rows)} rows equal shop/products.json")
```

### Python: `python/scrape.py`

```python
# Runs inside the sandbox with the Playwright the template ships.
import json

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1200, "height": 640}, device_scale_factor=2)
    # The web server started a moment ago; retry until it answers.
    for attempt in range(51):
        try:
            page.goto("http://localhost:8000/")
            break
        except Exception:
            if attempt == 50:
                raise
            page.wait_for_timeout(200)
    page.locator(".product").first.wait_for()
    page.screenshot(path="/home/user/page.png")
    rows = [
        {
            "name": card.locator(".name").inner_text().strip(),
            "price": float(card.locator(".price").inner_text().replace("$", "")),
            "stock": card.locator(".stock").inner_text().strip(),
        }
        for card in page.locator(".product").all()
    ]
    with open("/home/user/rows.json", "w") as f:
        json.dump(rows, f, indent=2)
    print(f'Chromium loaded "{page.title()}" and found {len(rows)} products')
    browser.close()
```

Also in `python/`: [`../shop/index.html`](python/../shop/index.html), [`../shop/products.json`](python/../shop/products.json).

## What you'll see

```text
Sandbox h-b4d442872c61-4e0fa40d54e42971 is ready
Serving the shop page on port 8000
Chromium loaded "Field Supply Co." and found 6 products
Saved page.png (88 KB) and rows.json
  Trail coffee mug     $ 14.00  In stock
  Canvas tote bag      $ 22.50  In stock
  Wool beanie          $ 28.00  Only 3 left
  Steel water bottle   $ 31.99  In stock
  Notebook, dot grid   $  9.75  Sold out
  Desk lamp            $ 64.00  In stock
All 6 rows equal shop/products.json
```

## How it works

- `Sandbox.create("playwright")` starts a microVM with Playwright for Node and Python and its Chromium, Firefox and WebKit.
- `files.write` uploads the shop page from [`shop/`](shop/), and `commands.run(..., { background: true })` serves it on port 8000 inside the sandbox, so the run depends on no outside website.
- The scraper waits for the products JavaScript renders, saves a screenshot and reads each card; `files.read` with the `bytes` format brings the PNG back, and the JSON is compared with the data the page was built from.

## Next steps

- [Let Claude or an OpenAI model fill out a form on a Linux desktop](../computer-use/)
- [Watch and control a sandbox desktop from your browser](../live-desktop/)
- [The template gallery](https://blinkvm.dev/docs/sandboxes/templates/gallery/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Screenshot and scrape a web page with Playwright, get PNG and JSON back" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/05-browser-and-computer-use/browser-automation/typescript
3. npm install && node index.ts
4. Done when: it saves `page.png` and `rows.json` and prints `All 6 rows equal shop/products.json`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>This recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
