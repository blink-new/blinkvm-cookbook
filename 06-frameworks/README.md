# Agent frameworks and MCP

Give agents built with the OpenAI Agents SDK, LangChain, the AI SDK, Mastra, CrewAI and others a sandbox, or connect any MCP client.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Give an OpenAI Agents SDK agent a sandbox tool](openai-agents/) | Ask an agent to calculate net sales from a CSV file that only its Python tool can read inside a BlinkVM sandbox. | Python, TypeScript | about 5 s |
| [Give an AI SDK agent a sandbox tool](vercel-ai-sdk/) | Use Vercel AI SDK 7 to run two Python cells in one sandbox and compare the average request time before and after removing the slowest request. | TypeScript | about 1 s |
| [Let Claude Desktop, Cursor or any MCP client run code in sandboxes](mcp-server/) | Connect a TypeScript MCP client to the BlinkVM server over stdio, list the tools and run Python in a fresh sandbox. | TypeScript | about 2 s |

[All sections](../README.md)
