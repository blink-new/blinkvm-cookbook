# Agent frameworks and MCP

Give agents built with the OpenAI Agents SDK, LangChain, the AI SDK, Mastra, CrewAI and others a sandbox, or connect any MCP client.

| Recipe | What you get | Languages | Runs in |
| --- | --- | --- | --- |
| [Give an OpenAI Agents SDK agent a sandbox tool](openai-agents/) | Ask an agent to calculate net sales from a CSV file that only its Python tool can read inside a BlinkVM sandbox. | Python, TypeScript | about 4 s with the fixed model reply |
| [Give an AI SDK agent a sandbox tool](vercel-ai-sdk/) | Use Vercel AI SDK 7 to run two Python cells in one sandbox and compare the average request time before and after removing the slowest request. | TypeScript | about 1 s with the fixed model reply |
| [Give a LangChain or LangGraph agent a Python sandbox](langchain/) | Have a LangChain agent read a JSON inventory file and calculate how many notebooks to order, using a Python tool or the Deep Agents sandbox backend. | Python, TypeScript | about 3 s with the fixed model reply |
| [Give a Mastra agent a BlinkVM workspace](mastra/) | Have a Mastra agent count HTTP responses by status code in a sandbox, then read the report it saved before deleting the workspace. | TypeScript | about 2 s with the fixed model reply |
| [Let Claude Desktop, Cursor or any MCP client run code in sandboxes](mcp-server/) | Connect a Python or TypeScript MCP client to BlinkVM over stdio, list the tools and run Python in a fresh sandbox. | TypeScript, Python | about 2 s |
| [Give a CrewAI, agno, pydantic-ai or smolagents agent a sandbox tool](python-agent-frameworks/) | Choose a Python framework and let its agent count duplicate order IDs in a file inside a BlinkVM sandbox. | Python | about 4 s with the fixed model reply |

[All sections](../README.md)
