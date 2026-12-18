# Let Claude Desktop, Cursor or any MCP client run code in sandboxes

Connect a Python or TypeScript MCP client to BlinkVM over stdio, list the tools and run Python in a fresh sandbox.

**Done when:** the tool list includes `run`, the command prints `12 unique routes` and the server reports the sandbox ID followed by `deleted`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/mcp-server
   ```

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv and Node 22.18 or later): `cd python && npm install && uv run main.py`. No uv? `cd python && npm install && pip install mcp==2.3.0 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "route-counter", version: "1.0.0" });
const transport = new StdioClientTransport({
  command: resolve("node_modules/.bin/blinkvm-mcp"),
  env: process.env as Record<string, string>,
});

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const names = tools.map((tool) => tool.name);
  console.log("Available tools:");
  for (let i = 0; i < names.length; i += 5) {
    console.log(names.slice(i, i + 5).join(", "));
  }
  if (!names.includes("run")) {
    throw new Error("The run tool needs create, exec and lifecycle permissions.");
  }

  const result = await client.callTool({
    name: "run",
    arguments: {
      command: `python3 -c 'from itertools import permutations
cities = ["NYC", "SFO", "LAX", "SEA"]
print(len(list(permutations(cities, 2))), "unique routes")'`,
      timeoutSeconds: 30,
    },
  });
  if (!Array.isArray(result.content)) throw new Error("Missing MCP content");
  const output = result.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
  console.log(output.replace(/ · (\S+ deleted)$/, "\n$1"));
  if (result.isError || !output.startsWith("exit code 0\n")) throw new Error("Sandbox command failed");
} finally {
  await client.close();
}
```

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["mcp==2.3.0"]
# ///
import asyncio
import os
import re
from pathlib import Path

from mcp import Client, StdioServerParameters
from mcp.types import TextContent


async def main():
    server = StdioServerParameters(
        command=str(Path(__file__).parent / "node_modules/.bin/blinkvm-mcp"),
        env=os.environ.copy(),
    )
    async with Client(server) as client:
        names = [tool.name for tool in (await client.list_tools()).tools]
        print("Available tools:")
        for i in range(0, len(names), 5):
            print(", ".join(names[i : i + 5]))
        if "run" not in names:
            raise RuntimeError("The run tool needs create, exec and lifecycle permissions.")

        command = """python3 -c 'from itertools import permutations
cities = ["NYC", "SFO", "LAX", "SEA"]
print(len(list(permutations(cities, 2))), "unique routes")'"""
        result = await client.call_tool("run", {"command": command, "timeoutSeconds": 30})
        output = "\n".join(part.text for part in result.content if isinstance(part, TextContent))
        print(re.sub(r" · (\S+ deleted)$", r"\n\1", output))
        if result.is_error or not output.startswith("exit code 0\n"):
            raise RuntimeError("Sandbox command failed")


asyncio.run(main())
```

Also used: [`python/package.json`](python/package.json).

</details>

## What you'll see

```text
Available tools:
run, create, exec, push, pull
read_file, write_file, list_files, process_output, list_processes
kill_process, preview, list, get, logs
pause, resume, ai_usage, delete
exit code 0
--- stdout
12 unique routes

--- stderr

--- exit 0 · 0.6s (start 0.3s, run 0.1s) · default · $0
h-fe73c71d4011-c88942a78194c190 deleted
```

## How it works

- `npm install` installs the same pinned BlinkVM server in either directory. Python starts it with `Client` and `StdioServerParameters`. TypeScript uses `StdioClientTransport`.
- `list_tools()` or `listTools()` shows the tools available to your key. Use `call_tool()` or `callTool()` to ask `run` to count routes between four cities. The server limits the command to 30 seconds and deletes the sandbox afterward.
- For Claude Desktop (`claude_desktop_config.json`) or Cursor (`~/.cursor/mcp.json`), use the absolute path to the executable in your chosen directory and set your key. This config uses the TypeScript directory. Keep the key out of version control.

  ```json
  {
    "mcpServers": {
      "blinkvm": {
        "command": "/absolute/path/to/typescript/node_modules/.bin/blinkvm-mcp",
        "env": { "BLINK_SANDBOX_API_KEY": "odr_sk_..." }
      }
    }
  }
  ```

## Next steps

- [Give an OpenAI Agents SDK agent a sandbox tool](../openai-agents/)
- [Read the BlinkVM SDK reference](https://blinkvm.dev/docs/sdks/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let Claude Desktop, Cursor or any MCP client run code in sandboxes" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/mcp-server/typescript
3. npm install && node index.ts
4. Done when: the tool list includes `run`, the command prints `12 unique routes` and the server reports the sandbox ID followed by `deleted`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
