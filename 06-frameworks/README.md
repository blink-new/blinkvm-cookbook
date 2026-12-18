# Agent frameworks and MCP

Compare nine ways to give an agent a sandbox tool, run shell commands in a Mastra workspace, or connect an MCP client.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Give your agent framework a sandbox tool](agent-frameworks/) | Run Python on a sales CSV with the OpenAI Agents SDK, AI SDK, LangChain, LangGraph, CrewAI, Agno, Pydantic AI or smolagents and check the answer in dollars. | Python, TypeScript | about 15 s plus the model's own time |
| [Give a Mastra agent a BlinkVM workspace](mastra/) | Have a Mastra agent count HTTP responses by status code in a sandbox, then read the report it saved before deleting the workspace. | TypeScript | about 2 s plus the model's own time |
| [Let Claude Desktop, Cursor or any MCP client run code in sandboxes](mcp-server/) | Connect a Python or TypeScript MCP client to BlinkVM over stdio, list the tools and run Python in a fresh sandbox. | TypeScript, Python | about 3 s |

[All sections](../README.md)
