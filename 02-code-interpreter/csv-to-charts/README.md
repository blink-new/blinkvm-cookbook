# Turn a CSV into charts with pandas and matplotlib

Upload a CSV to a sandbox, summarise it with pandas, chart it with matplotlib, and download the PNG.

**Done when:** it prints sales for each year (`2026: $1,835,910 in sales, 57.0% online`), the best month, and saves `sales.png`.

![A line chart of 36 months of made-up sales: online in blue rises past in-store in grey in April 2025, marked with a dashed line](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 s | under $0.001 | Python, TypeScript | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/csv-to-charts/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/csv-to-charts/typescript
   npm install && node index.ts
   ```

## The code

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import struct
from pathlib import Path

from blinkvm import Sandbox

# sales.csv is made-up sample data: 36 months of online and in-store sales, in US dollars.
csv = (Path(__file__).parent.parent / "sales.csv").read_text()
analysis = """
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import pandas as pd

df = pd.read_csv("/home/user/sales.csv", parse_dates=["month"])
df["total"] = df["online"] + df["store"]
print(f"Read {len(df)} months, {df.month.min():%b %Y} to {df.month.max():%b %Y}")
yearly = df.groupby(df.month.dt.year)[["online", "total"]].sum()
for year, row in yearly.iterrows():
    print(f"{year}: ${row.total:,.0f} in sales, {row.online / row.total:.1%} online")
best = df.loc[df.total.idxmax()]
print(f"Best month: {best.month:%B %Y}, ${best.total:,.0f}")
crossover = df[df.online > df.store].month.min()
print(f"Online first beat stores in {crossover:%B %Y}")

fig, ax = plt.subplots(figsize=(10, 5), dpi=150)
ax.plot(df.month, df.store / 1000, color="#94a3b8", linewidth=2.5, label="In store")
ax.plot(df.month, df.online / 1000, color="#2563eb", linewidth=2.5, label="Online")
ax.axvline(crossover, color="#64748b", linestyle="--", linewidth=1)
ax.annotate(f"Online passes in-store, {crossover:%b %Y}", (crossover, 125), xytext=(8, 0),
            textcoords="offset points", color="#334155")
ax.set_title("Monthly sales by channel ($ thousands)", loc="left", fontsize=14)
ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %Y"))
ax.legend(frameon=False, loc="upper left")
ax.grid(axis="y", alpha=0.3)
ax.spines[["top", "right"]].set_visible(False)
fig.savefig("/home/user/sales.png", bbox_inches="tight")
"""

with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/sales.csv", csv)
    run = sbx.run_code(analysis, timeout=60)
    if run.error:
        raise SystemExit(f"{run.error.name}: {run.error.value}\n{run.error.traceback}")
    print("".join(run.logs.stdout).strip())

    png = sbx.files.read("/home/user/sales.png", format="bytes")
    Path("sales.png").write_bytes(png)
    width, height = struct.unpack(">II", png[16:24])
    print(f"Saved the chart to sales.png ({width}x{height} pixels)")
```

### TypeScript: `typescript/index.ts`

```ts
import { readFileSync, writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

// sales.csv is made-up sample data: 36 months of online and in-store sales, in US dollars.
const csv = readFileSync(new URL("../sales.csv", import.meta.url), "utf8");
const analysis = `
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import pandas as pd

df = pd.read_csv("/home/user/sales.csv", parse_dates=["month"])
df["total"] = df["online"] + df["store"]
print(f"Read {len(df)} months, {df.month.min():%b %Y} to {df.month.max():%b %Y}")
yearly = df.groupby(df.month.dt.year)[["online", "total"]].sum()
for year, row in yearly.iterrows():
    print(f"{year}: \${row.total:,.0f} in sales, {row.online / row.total:.1%} online")
best = df.loc[df.total.idxmax()]
print(f"Best month: {best.month:%B %Y}, \${best.total:,.0f}")
crossover = df[df.online > df.store].month.min()
print(f"Online first beat stores in {crossover:%B %Y}")

fig, ax = plt.subplots(figsize=(10, 5), dpi=150)
ax.plot(df.month, df.store / 1000, color="#94a3b8", linewidth=2.5, label="In store")
ax.plot(df.month, df.online / 1000, color="#2563eb", linewidth=2.5, label="Online")
ax.axvline(crossover, color="#64748b", linestyle="--", linewidth=1)
ax.annotate(f"Online passes in-store, {crossover:%b %Y}", (crossover, 125), xytext=(8, 0),
            textcoords="offset points", color="#334155")
ax.set_title("Monthly sales by channel ($ thousands)", loc="left", fontsize=14)
ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %Y"))
ax.legend(frameon=False, loc="upper left")
ax.grid(axis="y", alpha=0.3)
ax.spines[["top", "right"]].set_visible(False)
fig.savefig("/home/user/sales.png", bbox_inches="tight")
`;

const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  await sbx.files.write("/home/user/sales.csv", csv);
  const run = await sbx.runCode(analysis, { timeoutMs: 60_000 });
  if (run.error) throw new Error(`${run.error.name}: ${run.error.value}\n${run.error.traceback}`);
  console.log(run.logs.stdout.join("").trim());

  const png = Buffer.from(await sbx.files.read("/home/user/sales.png", { format: "bytes" }));
  writeFileSync("sales.png", png);
  console.log(`Saved the chart to sales.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
} finally {
  await sbx.kill();
}
```

## What you'll see

```text
Sandbox h-b4d442872c61-a2bd1c6da50b6d52 is ready
Read 36 months, Jan 2024 to Dec 2026
2024: $1,308,630 in sales, 45.2% online
2025: $1,558,810 in sales, 51.1% online
2026: $1,835,910 in sales, 57.0% online
Best month: December 2026, $227,800
Online first beat stores in April 2025
Saved the chart to sales.png (1269x677 pixels)
```

## How it works

- `files.write` uploads `sales.csv` (made-up sample data in the recipe folder) to the sandbox; swap in your own file.
- `runCode` (Python: `run_code`) runs the pandas and matplotlib code in a `code-interpreter-v1` sandbox, which has both installed, and returns what it printed. An exception comes back as data in `error`, with its traceback.
- The code saves the chart with `savefig`, and `files.read(path, { format: "bytes" })` (Python: `format="bytes"`) downloads it.

## Next steps

- [Query a million-row Parquet file with DuckDB](../duckdb-sql/)
- [Let Claude or GPT run Python to answer questions and draw charts](../model-code-interpreter/)
- [Move files in and out of a sandbox](https://blinkvm.dev/docs/sandboxes/files/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Turn a CSV into charts with pandas and matplotlib" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/csv-to-charts/python
3. uv run main.py
4. Done when: it prints sales for each year (`2026: $1,835,910 in sales, 57.0% online`), the best month, and saves `sales.png`.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>This recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
