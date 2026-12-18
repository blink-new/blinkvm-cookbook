# AI code interpreter and data

Let a model run the code it writes, keep notebook state between runs, turn data into charts, and keep secrets and the network locked down.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Let Claude run Python to answer questions and draw charts](claude-code-interpreter/) | Claude writes Python, a sandbox runs it, and you get Claude's answer plus the matplotlib chart the code drew, saved as a PNG. | TypeScript, Python | about 3 s |
| [Give OpenAI models a Python code interpreter with tool calling](openai-code-interpreter/) | An OpenAI model calls a run_python function through the Responses API, a sandbox runs the code, and the model answers from the real output and chart. | TypeScript, Python | about 5 s |
| [Run notebook cells that keep their state, in six languages](stateful-notebook/) | Send cells one at a time to Python, JavaScript, TypeScript, R, Java and Bash kernels in one sandbox; each kernel keeps its variables between cells. | TypeScript, Python | about 15 s |
| [Turn a CSV into charts with pandas and matplotlib](csv-to-charts/) | Upload a CSV to a sandbox, summarise it with pandas, chart it with matplotlib, and download the PNG. | Python, TypeScript | about 1 s |
| [Query a million-row Parquet file with DuckDB in a sandbox](duckdb-sql/) | Install DuckDB in a running sandbox, write a million orders to a Parquet file, and get exact revenue by region back from one SQL query. | Python, TypeScript | about 4 s |
| [Run untrusted AI code with no internet and a hard timeout](untrusted-code/) | Run code you did not write in a sandbox with no network, stop an endless loop at a time limit, and get every failure back as data, not exceptions. | TypeScript, Python | about 10 s |
| [Let an agent call an API with a key it can never read](secret-api-key/) | Give a sandbox an API key as a secret rule: requests to the allowed host are authenticated on the way out, and code inside only ever sees a placeholder. | TypeScript, Python | about 2 s |

[All sections](../README.md)
