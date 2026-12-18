# BlinkVM Cookbook

Runnable recipes for [BlinkVM](https://blinkvm.dev): sandboxes (Linux microVMs for AI agents that start in under a second) and GitHub Actions runners. 13 recipes, 24 programs in TypeScript and Python, every one run against production on every change.

**Browse them with pictures and search at [blinkvm.dev/cookbook](https://blinkvm.dev/cookbook/).**

## Run your first sandbox

1. Set your key. [Get one](https://app.blinkvm.dev/app/keys), or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run [hello-sandbox](01-start-here/hello-sandbox/) in TypeScript (Node 22.18+) or Python ([uv](https://docs.astral.sh/uv/)):

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/01-start-here/hello-sandbox
   (cd typescript && npm install && node index.ts)
   (cd python && uv run main.py)
   ```

   You'll see the sandbox start, run a command, write and read a file, and delete itself.

Here for CI runners? Start at [10-ci-runners](10-ci-runners/).

## All recipes

### [Start here](01-start-here/)

Start a sandbox, run code in it, move files in and out, and share a web server, in TypeScript or Python.

- [Run code in a cloud sandbox and delete it automatically](01-start-here/hello-sandbox/): Start a Linux microVM, run a command, write and read a file, then delete it, in about a second. <sub>TypeScript, Python</sub>

### [AI code interpreter and data](02-code-interpreter/)

Let a model run the code it writes, keep notebook state between runs, turn data into charts, and keep secrets and the network locked down.

- [Let Claude run Python to answer questions](02-code-interpreter/claude-code-interpreter/): Claude writes Python, a sandbox runs it, and Claude answers with the result. <sub>TypeScript, Python · Anthropic key optional</sub>

### [App previews](04-app-previews/)

Run AI-written apps in a sandbox and share them at a live HTTPS preview URL: React, Next.js, Streamlit and Expo.

- [Edit a running React app and share a live preview URL](04-app-previews/live-app-preview/): Replace a React component in a running Vite project and share a signed link to an interactive color palette. <sub>TypeScript, Python</sub>
- [Turn a prompt into a running web app with a live preview](04-app-previews/prompt-to-app/): Ask Claude for a React tip calculator, render it in Chromium and send the heading back to Claude before sharing the preview. <sub>TypeScript, Python · Anthropic key optional</sub>
- [Publish a Streamlit dashboard from a sandbox](04-app-previews/streamlit-dashboard/): Turn 14 days of bike rental counts into a live bar chart, then open the signed link in Chromium to verify the dashboard. <sub>Python, TypeScript</sub>
- [Preview an Expo app in the browser](04-app-previews/expo-preview/): Edit an Expo Router screen and open a water tracker built with React Native at a signed web URL. <sub>TypeScript, Python</sub>
- [Build an AI data analyst web app with Next.js](04-app-previews/ai-data-analyst-app/): Ask Claude a question about a CSV and get a Next.js report with the answer, the Python behind it and a downloadable chart. <sub>TypeScript · Anthropic key optional</sub>

### [Agent frameworks and MCP](06-frameworks/)

Give agents built with the OpenAI Agents SDK, LangChain, the AI SDK, Mastra, CrewAI and others a sandbox, or connect any MCP client.

- [Give an OpenAI Agents SDK agent a sandbox tool](06-frameworks/openai-agents/): Ask an agent to calculate net sales from a CSV file that only its Python tool can read inside a BlinkVM sandbox. <sub>Python, TypeScript · OpenAI key optional</sub>
- [Give an AI SDK agent a sandbox tool](06-frameworks/vercel-ai-sdk/): Use Vercel AI SDK 7 to run two Python cells in one sandbox and compare the average request time before and after removing the slowest request. <sub>TypeScript · OpenAI key optional</sub>
- [Give a LangChain agent a Python sandbox](06-frameworks/langchain/): Have a LangChain agent read a JSON inventory file and calculate how many notebooks to order, using a Python tool or the Deep Agents sandbox backend. <sub>Python, TypeScript · OpenAI key optional</sub>
- [Give a Mastra agent a BlinkVM workspace](06-frameworks/mastra/): Have a Mastra agent count HTTP responses by status code in a sandbox, then read the report it saved before deleting the workspace. <sub>TypeScript · OpenAI key optional</sub>
- [Let Claude Desktop, Cursor or any MCP client run code in sandboxes](06-frameworks/mcp-server/): Connect a TypeScript MCP client to the BlinkVM server over stdio, list the tools and run Python in a fresh sandbox. <sub>TypeScript</sub>
- [Give a CrewAI, agno, pydantic-ai or smolagents agent a sandbox tool](06-frameworks/python-agent-frameworks/): Choose a Python framework and let its agent count duplicate order IDs in a file inside a BlinkVM sandbox. <sub>CrewAI, Agno, Pydantic AI, smolagents · OpenAI key optional</sub>

## How every recipe is tested

- [`tests/run.mjs`](tests/run.mjs) runs every recipe, in every language it ships in, against production BlinkVM on every pull request and every push to `main`.
- A run passes only when the program exits cleanly, its output matches the patterns in its `recipe.json`, and it left nothing behind. The runner records every sandbox, template, volume and secret the recipe's own create calls returned, checks each by id afterwards, and deletes and fails anything left over.
- CI has no model keys. A recipe that calls Claude or an OpenAI model runs against a stand-in that gives the same fixed reply every time ([`tests/mock-llm.mjs`](tests/mock-llm.mjs)), and the runner checks that the sandbox's real output reached the model. Everything that happens in the sandbox runs for real.
- No model key yourself? `npm run recipe -- <name>` in the repo root runs any recipe with that same fixed reply, so every recipe runs with only a BlinkVM key.
- Each page is generated from the tested code by [`scripts/build.mjs`](scripts/build.mjs), and CI fails if a page no longer matches its code.

## Add a recipe

Copy a recipe folder, change `recipe.json` and the code, run `npm run recipe -- <name>`, then `npm run build`. Open a pull request: CI runs it against production.

## License

[MIT](LICENSE)
