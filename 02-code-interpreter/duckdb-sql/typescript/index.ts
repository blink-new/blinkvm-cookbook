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
