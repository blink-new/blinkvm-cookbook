# Query a million-row Parquet file with DuckDB in a sandbox

Install DuckDB in a running sandbox, write a million orders to a Parquet file, query exact revenue by region, and download a chart of it.

**Done when:** it prints revenue for each region, `Total  1,000,000 orders  $ 54,995,000.00`, how long the query took, and saves `revenue.png`.

![A horizontal bar chart of revenue by region from a million orders queried with DuckDB: north $15.71M, east $15.71M, south $15.71M, west $7.86M](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | Python, TypeScript | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/duckdb-sql
   ```

3. Run any variant:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`
   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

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

# DuckDB writes the Parquet file itself, from a formula, so every run has the same million orders.
make_data = """
import os
import duckdb

con = duckdb.connect()
con.sql('''
    COPY (
        SELECT i AS order_id,
               DATE '2026-01-01' + CAST(i % 365 AS INTEGER) AS day,
               ['north', 'south', 'east', 'west'][1 + i * 37 % 7 % 4] AS region,
               CAST((500 + i * 7919 % 10000) / 100 AS DECIMAL(10, 2)) AS amount
        FROM range(1000000) t(i)
    ) TO '/home/user/orders.parquet' (FORMAT parquet)
''')
print(f"Wrote orders.parquet: {os.path.getsize('/home/user/orders.parquet') / 1e6:.1f} MB")
"""
query = """
import time

started = time.perf_counter()
rows = con.sql('''
    SELECT region, count(*) AS orders, sum(amount) AS revenue, avg(amount) AS average
    FROM '/home/user/orders.parquet'
    GROUP BY region
    ORDER BY revenue DESC
''').fetchall()
elapsed_ms = (time.perf_counter() - started) * 1000
for region, orders, revenue, average in rows:
    print(f"{region:<6} {orders:>8,} orders  ${revenue:>14,.2f}  average ${average:.2f}")
print(f"Total  {sum(r[1] for r in rows):>8,} orders  ${sum(r[2] for r in rows):>14,.2f}")
print(f"Query took {elapsed_ms:.0f} ms")
"""
# The kernel still has `rows` from the query; matplotlib draws them and saves the PNG in the sandbox.
chart = """
import matplotlib.pyplot as plt

regions = [r[0] for r in rows][::-1]
millions = [float(r[2]) / 1e6 for r in rows][::-1]
fig, ax = plt.subplots(figsize=(8, 3.6), dpi=150)
bars = ax.barh(regions, millions, color="#f59e0b")
ax.bar_label(bars, labels=[f"${m:.2f}M" for m in millions], padding=4)
ax.set_title("Revenue by region from 1,000,000 orders in Parquet", loc="left")
ax.set_xlabel("Revenue ($ millions)")
ax.set_xlim(0, max(millions) * 1.2)
ax.spines[["top", "right"]].set_visible(False)
fig.savefig("/home/user/revenue.png", bbox_inches="tight")
"""

with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    # The kernel keeps `con` between cells; %%capture hides pip's progress output.
    for cell in ["%%capture\n%pip install duckdb==2.0.1", make_data, query, chart]:
        run = sbx.run_code(cell, timeout=120)
        if run.error:
            raise SystemExit(f"{run.error.name}: {run.error.value}\n{run.error.traceback}")
        if run.logs.stdout:
            print("".join(run.logs.stdout).rstrip())

    png = sbx.files.read("/home/user/revenue.png", format="bytes")
    Path("revenue.png").write_bytes(png)
    width, height = struct.unpack(">II", png[16:24])
    print(f"Saved the chart to revenue.png ({width}x{height} pixels)")
```

<details>
<summary><b>TypeScript</b>: <code>typescript/index.ts</code></summary>

```ts
import { writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

// DuckDB writes the Parquet file itself, from a formula, so every run has the same million orders.
const makeData = `
import os
import duckdb

con = duckdb.connect()
con.sql('''
    COPY (
        SELECT i AS order_id,
               DATE '2026-01-01' + CAST(i % 365 AS INTEGER) AS day,
               ['north', 'south', 'east', 'west'][1 + i * 37 % 7 % 4] AS region,
               CAST((500 + i * 7919 % 10000) / 100 AS DECIMAL(10, 2)) AS amount
        FROM range(1000000) t(i)
    ) TO '/home/user/orders.parquet' (FORMAT parquet)
''')
print(f"Wrote orders.parquet: {os.path.getsize('/home/user/orders.parquet') / 1e6:.1f} MB")
`;
const query = `
import time

started = time.perf_counter()
rows = con.sql('''
    SELECT region, count(*) AS orders, sum(amount) AS revenue, avg(amount) AS average
    FROM '/home/user/orders.parquet'
    GROUP BY region
    ORDER BY revenue DESC
''').fetchall()
elapsed_ms = (time.perf_counter() - started) * 1000
for region, orders, revenue, average in rows:
    print(f"{region:<6} {orders:>8,} orders  \${revenue:>14,.2f}  average \${average:.2f}")
print(f"Total  {sum(r[1] for r in rows):>8,} orders  \${sum(r[2] for r in rows):>14,.2f}")
print(f"Query took {elapsed_ms:.0f} ms")
`;
// The kernel still has `rows` from the query; matplotlib draws them and saves the PNG in the sandbox.
const chart = `
import matplotlib.pyplot as plt

regions = [r[0] for r in rows][::-1]
millions = [float(r[2]) / 1e6 for r in rows][::-1]
fig, ax = plt.subplots(figsize=(8, 3.6), dpi=150)
bars = ax.barh(regions, millions, color="#f59e0b")
ax.bar_label(bars, labels=[f"\${m:.2f}M" for m in millions], padding=4)
ax.set_title("Revenue by region from 1,000,000 orders in Parquet", loc="left")
ax.set_xlabel("Revenue ($ millions)")
ax.set_xlim(0, max(millions) * 1.2)
ax.spines[["top", "right"]].set_visible(False)
fig.savefig("/home/user/revenue.png", bbox_inches="tight")
`;

const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  // The kernel keeps `con` between cells; %%capture hides pip's progress output.
  for (const cell of ["%%capture\n%pip install duckdb==2.0.1", makeData, query, chart]) {
    const run = await sbx.runCode(cell, { timeoutMs: 120_000 });
    if (run.error) throw new Error(`${run.error.name}: ${run.error.value}\n${run.error.traceback}`);
    if (run.logs.stdout.length) console.log(run.logs.stdout.join("").trimEnd());
  }

  const png = Buffer.from(await sbx.files.read("/home/user/revenue.png", { format: "bytes" }));
  writeFileSync("revenue.png", png);
  console.log(`Saved the chart to revenue.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
} finally {
  await sbx.kill();
}
```

</details>

## What you'll see

```text
Sandbox h-a1008e7c91e9-2f45a1610706fa8e is ready
Wrote orders.parquet: 6.5 MB
north   285,715 orders  $ 15,712,920.83  average $55.00
east    285,714 orders  $ 15,712,786.68  average $54.99
south   285,714 orders  $ 15,712,761.66  average $54.99
west    142,857 orders  $  7,856,530.83  average $55.00
Total  1,000,000 orders  $ 54,995,000.00
Query took 15 ms
Saved the chart to revenue.png (1032x542 pixels)
```

## How it works

- `runCode` (Python: `run_code`) sends three cells to the Python kernel of a `code-interpreter-v1` sandbox: `%pip install duckdb`, then one that writes the Parquet file, then the query. The kernel keeps the DuckDB connection between cells.
- DuckDB's `COPY ... TO ... (FORMAT parquet)` builds the million rows from `range(1000000)`, so the data is the same on every run and the sums can be checked to the cent.
- The query reads the Parquet file straight from disk with `FROM '/home/user/orders.parquet'`; swap in your own file with `files.write`, or a URL with DuckDB's `httpfs`.
- A last cell draws the query's rows with matplotlib and saves `revenue.png` in the sandbox; `files.read(path, { format: "bytes" })` (Python: `format="bytes"`) downloads it.

## Next steps

- [Turn a CSV into charts with pandas and matplotlib](../csv-to-charts/)
- [Run notebook cells that keep their state, in six languages](../stateful-notebook/)
- [The default sandbox size, and how to pick a bigger one](https://blinkvm.dev/docs/concepts/sandboxes/#the-default-sandbox)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Query a million-row Parquet file with DuckDB in a sandbox" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/duckdb-sql/python
3. uv run main.py
4. Done when: it prints revenue for each region, `Total  1,000,000 orders  $ 54,995,000.00`, how long the query took, and saves `revenue.png`.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
