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
