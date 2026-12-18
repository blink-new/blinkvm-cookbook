# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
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

with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    # The kernel keeps `con` between cells; %%capture hides pip's progress output.
    for cell in ["%%capture\n%pip install duckdb==2.0.1", make_data, query]:
        run = sbx.run_code(cell, timeout=120)
        if run.error:
            raise SystemExit(f"{run.error.name}: {run.error.value}\n{run.error.traceback}")
        if run.logs.stdout:
            print("".join(run.logs.stdout).rstrip())
