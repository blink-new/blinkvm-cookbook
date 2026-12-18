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
