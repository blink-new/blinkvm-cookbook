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
