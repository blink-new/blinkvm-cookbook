# Query a million-row Parquet file with DuckDB in a sandbox

Install DuckDB in a running sandbox, write a million orders to a Parquet file, and get exact revenue by region back from one SQL query.

**Done when:** it prints revenue for each region, `Total  1,000,000 orders  $ 54,995,000.00`, and how long the query took.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | Python, TypeScript | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/duckdb-sql/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/duckdb-sql/typescript
   npm install && node index.ts
   ```

## The code

### Python: `python/main.py`

```python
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
```

### TypeScript: `typescript/index.ts`

```ts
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
```

## What you'll see

```text
Sandbox h-d23eb912a0d2-6b4e8f57d26fbf3c is ready
Wrote orders.parquet: 6.5 MB
north   285,715 orders  $ 15,712,920.83  average $55.00
east    285,714 orders  $ 15,712,786.68  average $54.99
south   285,714 orders  $ 15,712,761.66  average $54.99
west    142,857 orders  $  7,856,530.83  average $55.00
Total  1,000,000 orders  $ 54,995,000.00
Query took 11 ms
```

## How it works

- `runCode` (Python: `run_code`) sends three cells to the Python kernel of a `code-interpreter-v1` sandbox: `%pip install duckdb`, then one that writes the Parquet file, then the query. The kernel keeps the DuckDB connection between cells.
- DuckDB's `COPY ... TO ... (FORMAT parquet)` builds the million rows from `range(1000000)`, so the data is the same on every run and the sums can be checked to the cent.
- The query reads the Parquet file straight from disk with `FROM '/home/user/orders.parquet'`; swap in your own file with `files.write`, or a URL with DuckDB's `httpfs`.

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
4. Done when: it prints revenue for each region, `Total  1,000,000 orders  $ 54,995,000.00`, and how long the query took.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
