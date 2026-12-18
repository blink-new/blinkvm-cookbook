# Let Claude Desktop, Cursor or any MCP client run code in sandboxes

Connect a Python or TypeScript MCP client to BlinkVM over stdio, list the tools and run Python in a fresh sandbox.

**Done when:** the tool list includes `run`, the command prints `12 unique routes` and the server reports the sandbox ID followed by `deleted`.

![An MCP client listed the BlinkVM MCP server's tools (run, create, exec and more) and called run; the code ran in a sandbox and printed 12 unique routes, exit code 0](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 1–3 s | under $0.001 | TypeScript, Python | a BlinkVM key |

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

3. Run the TypeScript variant (Node 22.18 or later, runs in about 1 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv and Node 22.18 or later, runs in about 3 s): `cd python && npm install && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && npm install && pip install mcp==2.3.0 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Let Claude Desktop, Cursor or any MCP client run code in sandboxes" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/mcp-server/typescript
   3. npm install && node index.ts
   4. Done when: the tool list includes `run`, the command prints `12 unique routes` and the server reports the sandbox ID followed by `deleted`.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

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

The other variant:

- **Python**: [`python/main.py`](python/main.py), [`python/package.json`](python/package.json)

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

--- exit 0 · 0.5s (start 0.2s, run 0.1s) · default · $0
h-fe73c71d4011-f2d8ee3347816c0c deleted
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

- [Give your agent framework a sandbox tool](../agent-frameworks/)
- [Read the BlinkVM SDK reference](https://blinkvm.dev/docs/sdks/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
