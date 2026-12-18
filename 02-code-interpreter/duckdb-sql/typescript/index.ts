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

const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  // The kernel keeps `con` between cells; %%capture hides pip's progress output.
  for (const cell of ["%%capture\n%pip install duckdb==2.0.1", makeData, query]) {
    const run = await sbx.runCode(cell, { timeoutMs: 120_000 });
    if (run.error) throw new Error(`${run.error.name}: ${run.error.value}\n${run.error.traceback}`);
    if (run.logs.stdout.length) console.log(run.logs.stdout.join("").trimEnd());
  }
} finally {
  await sbx.kill();
}
