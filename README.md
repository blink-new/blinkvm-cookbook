# BlinkVM Cookbook

Runnable recipes for [BlinkVM](https://blinkvm.dev): sandboxes (Linux microVMs for AI agents) and GitHub Actions runners. 39 recipes: 35 TypeScript and 42 Python programs and 2 GitHub Actions workflows. Every program runs against production BlinkVM on every pull request from this repository and every push to `main`; the workflows are checked on the same pull requests and pushes and were verified on BlinkVM runners.

**Browse them with pictures and search at [blinkvm.dev/cookbook](https://blinkvm.dev/cookbook/).**

## Run your first sandbox

1. Set your key. [Get one](https://app.blinkvm.dev/app/keys), or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run [hello-sandbox](01-start-here/hello-sandbox/) straight from GitHub with [uv](https://docs.astral.sh/uv/); there's nothing to clone:

   ```sh
   uv run https://raw.githubusercontent.com/blink-new/blinkvm-cookbook/main/01-start-here/hello-sandbox/python/main.py
   ```

   You'll see the sandbox start, run a command, write and read a file, and delete itself.

3. Get every recipe, in TypeScript and Python:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/hello-sandbox
   ```

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`

Here for CI runners? Start at [10-ci-runners](10-ci-runners/).

## All recipes

### [Start here](01-start-here/)

Start a sandbox, run code in it, move files in and out, and share a web server, in TypeScript or Python.

- [Run code in a cloud sandbox and delete it automatically](01-start-here/hello-sandbox/): Start a Linux microVM, run a command, write and read a file, then delete it, in about a second. <sub>TypeScript, Python</sub>
- [Run a local project's tests in a sandbox and stream the output](01-start-here/run-local-project/): Upload a small Python package, watch each pytest result arrive and save the JUnit XML report on your computer. <sub>TypeScript, Python</sub>
- [Share a web server from a sandbox with an expiring HTTPS link](01-start-here/preview-url/): Serve a page on port 3000, fetch it over HTTPS and see exactly when the signed link expires. <sub>TypeScript, Python</sub>
- [Open a live terminal in a sandbox and drive it from code](01-start-here/live-terminal/): Send commands to one shell, stream its replies and check the working directory and terminal size from inside the sandbox. <sub>TypeScript, Python</sub>

### [AI code interpreter and data](02-code-interpreter/)

Let a model run the code it writes, keep notebook state between runs, turn data into charts, and keep secrets and the network locked down.

- [Let Claude or GPT run Python to answer questions and draw charts](02-code-interpreter/model-code-interpreter/): Claude or an OpenAI model writes Python, a sandbox runs it, and you get the model's answer plus the matplotlib chart the code drew, saved as a PNG. <sub>TypeScript, Python · Anthropic or OpenAI key optional</sub>
- [Run notebook cells that keep their state, in six languages](02-code-interpreter/stateful-notebook/): Send cells one at a time to Python, JavaScript, TypeScript, R, Java and Bash kernels in one sandbox; each kernel keeps its variables between cells. <sub>TypeScript, Python</sub>
- [Turn a CSV into charts with pandas and matplotlib](02-code-interpreter/csv-to-charts/): Upload a CSV to a sandbox, summarise it with pandas, chart it with matplotlib, and download the PNG. <sub>Python, TypeScript</sub>
- [Query a million-row Parquet file with DuckDB in a sandbox](02-code-interpreter/duckdb-sql/): Install DuckDB in a running sandbox, write a million orders to a Parquet file, query exact revenue by region, and download a chart of it. <sub>Python, TypeScript</sub>
- [Run untrusted AI code with no internet and a hard timeout](02-code-interpreter/untrusted-code/): Run code you did not write in a sandbox with no network, stop an endless loop at a time limit, and get every failure back as data, not exceptions. <sub>TypeScript, Python</sub>
- [Let an agent call an API with a key it can never read](02-code-interpreter/secret-api-key/): Give a sandbox an API key as a secret rule: requests to the allowed host are authenticated on the way out, and code inside only ever sees a placeholder. <sub>TypeScript, Python</sub>

### [Coding agents](03-coding-agents/)

Run Claude Code, Codex and other agent CLIs on a repo in a sandbox, or build your own agent that edits, runs and tests code.

- [Run Claude Code, Codex or OpenCode on a repo in a sandbox](03-coding-agents/agent-cli/): Run Claude Code, Codex or OpenCode headless on a repo with a failing test, in a sandbox made from that agent's template, then check the tests and print the diff. <sub>TypeScript, Python · Anthropic or OpenAI key optional</sub>
- [Build a coding agent that edits, runs and tests code](03-coding-agents/build-a-coding-agent/): Claude reads a repo, writes a fix and runs the tests through three tools you run in a sandbox; then you rerun the tests and print the diff. <sub>TypeScript, Python · Anthropic key optional</sub>
- [Race coding agents in parallel sandboxes and keep the patch that passes](03-coding-agents/parallel-agents/): Run three Claude Code agents at once, one sandbox each, with a different approach each; run the tests on every patch and keep the one that passes. <sub>TypeScript, Python · Anthropic key optional</sub>

### [App previews](04-app-previews/)

Run AI-written apps in a sandbox and share them at a live HTTPS preview URL: React, Next.js, Streamlit and Expo.

- [Turn a prompt into a running web app with a live preview](04-app-previews/prompt-to-app/): Ask Claude to build a React tip calculator, check the bill split in Chromium and share the running app with a signed link. <sub>TypeScript, Python · Anthropic key optional</sub>
- [Publish a Streamlit dashboard from a sandbox](04-app-previews/streamlit-dashboard/): Turn 14 days of bike rental counts into a live bar chart, then open the signed link in Chromium to verify the dashboard. <sub>Python, TypeScript</sub>
- [Preview an Expo app in the browser](04-app-previews/expo-preview/): Edit an Expo Router screen and open a water tracker built with React Native at a signed web URL. <sub>TypeScript, Python</sub>
- [Build an AI data analyst web app with Next.js](04-app-previews/ai-data-analyst-app/): Ask Claude a question about a CSV and get a Next.js report with the answer, the Python behind it and a downloadable chart. <sub>TypeScript · Anthropic key optional</sub>

### [Browser and computer use](05-browser-and-computer-use/)

Drive a headless browser, or give a model a full Linux desktop to see, click and type on.

- [Screenshot and scrape a web page with Playwright, get PNG and JSON back](05-browser-and-computer-use/browser-automation/): Headless Chromium in a sandbox loads a page that renders with JavaScript, saves a screenshot and extracts every product into JSON. <sub>TypeScript, Python</sub>
- [Let Claude or an OpenAI model fill out a form on a Linux desktop](05-browser-and-computer-use/computer-use/): A model sees a sandbox's desktop in screenshots, clicks and types until a sign-up form in Chrome is sent, and the recipe checks what the form saved. <sub>Python, TypeScript · Anthropic or OpenAI key optional</sub>
- [Watch and control a sandbox desktop from your browser](05-browser-and-computer-use/live-desktop/): Start an Xfce desktop in a sandbox and open it in any browser at a signed noVNC link, to watch an agent work or take over the mouse and keyboard. <sub>TypeScript, Python</sub>

### [Agent frameworks and MCP](06-frameworks/)

Give agents built with the OpenAI Agents SDK, LangChain, the AI SDK, Mastra, CrewAI and others a sandbox, or connect any MCP client.

- [Give an OpenAI Agents SDK agent a sandbox tool](06-frameworks/openai-agents/): Ask an agent to calculate net sales from a CSV file that only its Python tool can read inside a BlinkVM sandbox. <sub>Python, TypeScript · OpenAI key optional</sub>
- [Give an AI SDK agent a sandbox tool](06-frameworks/vercel-ai-sdk/): Use Vercel AI SDK 7 to run two Python cells in one sandbox and compare the average request time before and after removing the slowest request. <sub>TypeScript · OpenAI key optional</sub>
- [Give a LangChain or LangGraph agent a Python sandbox](06-frameworks/langchain/): Have a LangChain agent read a JSON inventory file and calculate how many notebooks to order, using a Python tool or the Deep Agents sandbox backend. <sub>Python, TypeScript · OpenAI key optional</sub>
- [Give a Mastra agent a BlinkVM workspace](06-frameworks/mastra/): Have a Mastra agent count HTTP responses by status code in a sandbox, then read the report it saved before deleting the workspace. <sub>TypeScript · OpenAI key optional</sub>
- [Let Claude Desktop, Cursor or any MCP client run code in sandboxes](06-frameworks/mcp-server/): Connect a Python or TypeScript MCP client to BlinkVM over stdio, list the tools and run Python in a fresh sandbox. <sub>TypeScript, Python</sub>
- [Give a CrewAI, agno, pydantic-ai or smolagents agent a sandbox tool](06-frameworks/python-agent-frameworks/): Choose a Python framework and let its agent count duplicate order IDs in a file inside a BlinkVM sandbox. <sub>Python · OpenAI key optional</sub>

### [RL training and evals](07-rl-and-evals/)

Run rollouts in parallel sandboxes, score them with unit tests, and run benchmark tasks with Harbor.

- [Run RL rollouts in parallel sandboxes from one warm snapshot](07-rl-and-evals/parallel-rollouts/): Warm one sandbox with your grader's tools, snapshot it, start one sandbox per rollout from the snapshot, score each candidate with pytest, and get throughput and cost. <sub>Python, TypeScript</sub>
- [Score model-written Python with unit tests as a TRL GRPO reward](07-rl-and-evals/unit-test-rewards/): A TRL reward function that grades each completion's code against unit tests in its own offline sandbox and returns the share of tests it passes. <sub>Python</sub>
- [Run and grade a Terminal-Bench task with Harbor on BlinkVM](07-rl-and-evals/harbor/): Run Terminal-Bench 2.0's fix-git task with Harbor's reference solution in a BlinkVM sandbox and get its reward, with no model. <sub>Python</sub>

### [Persistence](08-persistence/)

Pause a sandbox with its memory and resume it later, fork it into copies, and keep files on volumes.

- [Pause a sandbox and resume it later with memory intact](08-persistence/pause-resume/): Keep a Python counter in memory through a manual pause and a timeout, then reconnect to the same process each time. <sub>TypeScript, Python</sub>
- [Snapshot a sandbox and fork it into independent copies](08-persistence/snapshot-and-fork/): Save a file in a snapshot, try two different edits in live forks and recover the original file after the source changes. <sub>TypeScript, Python</sub>
- [Keep files across sandboxes with a volume](08-persistence/volumes/): Write a checkpoint to a 1 GiB volume, delete the writer and read the same file from a fresh sandbox. <sub>TypeScript, Python</sub>

### [Custom templates](09-templates/)

Package your tools and a ready-to-serve app into a template, or start from any public Docker image.

- [Build a template with your tools and a ready-checked server](09-templates/custom-template/): Install jq in a Python image, generate a JSON endpoint and fetch it as soon as a sandbox starts. <sub>TypeScript, Python</sub>
- [Start a sandbox from any public Docker image](09-templates/any-docker-image/): Start Ubuntu 24.04 directly from Docker Hub, time the create call and ask Ubuntu which release and architecture it runs. <sub>TypeScript, Python</sub>
- [Run Docker containers inside a sandbox](09-templates/docker-in-sandbox/): Run BusyBox, build a second image from a Dockerfile and check the exit status of both containers before removing them. <sub>TypeScript, Python</sub>

### [CI runners](10-ci-runners/)

Run GitHub Actions jobs on BlinkVM runners by changing one line, and keep Docker layers cached between runs.

- [Move a GitHub Actions job to a BlinkVM runner in one line](10-ci-runners/one-line-switch/): Change `runs-on` from `ubuntu-latest` to `blink`, and the same job runs on a fresh BlinkVM microVM. <sub>GitHub Actions</sub>
- [Cache Docker layers between CI runs](10-ci-runners/docker-layer-cache/): Build a Docker image on a BlinkVM runner and reuse unchanged layers from the GitHub Actions cache on the next run. <sub>GitHub Actions</sub>

### [Migrate](11-migrate/)

Bring code written for another sandbox provider to BlinkVM. Step-by-step guides for each provider are at [blinkvm.dev/docs/migrate](https://blinkvm.dev/docs/migrate/).

- [Run your existing E2B code on BlinkVM by changing two settings](11-migrate/from-e2b/): Point unchanged E2B SDK code at BlinkVM with two environment variables: it creates a sandbox, runs a command, writes a file, runs code and kills it. <sub>TypeScript, Python</sub>
- [Keep your framework's E2B integration and run it on BlinkVM](11-migrate/framework-e2b-integrations/): Inspect AI, smolagents, OpenAI Agents and NeMo Gym run their E2B integrations on BlinkVM with two settings; OpenAI Agents also needs E2B_VALIDATE_API_KEY=false. <sub>Python</sub>

## How every recipe is tested

- [`tests/run.mjs`](tests/run.mjs) runs every TypeScript and Python program against production BlinkVM on every pull request from this repository and every push to `main`. Pull requests from forks get no key from GitHub, so a maintainer runs them after review.
- A run passes only when the program exits cleanly, its output matches the patterns in its `recipe.json`, and it left nothing behind. The runner records every sandbox, template, volume and secret that the BlinkVM API reports the recipe created, checks each by id afterwards, and deletes and fails anything left over. A recipe that should create a sandbox but was seen creating none fails too.
- CI has no model keys. A recipe that calls Claude or an OpenAI model runs against a stand-in that gives the same fixed reply every time ([`tests/mock-llm.mjs`](tests/mock-llm.mjs)), and the runner checks that the sandbox's real output reached it; for computer use, that every screenshot the model asked for was a real image. Everything that happens in the sandbox runs for real.
- No model key yourself? `npm run recipe -- <name>` in the repo root runs any recipe with that same fixed reply (`<name>:<variant>` runs one variant), so every program runs with only a BlinkVM key. The GitHub Actions workflows in [10-ci-runners](10-ci-runners/) need the BlinkVM GitHub App instead; CI checks them on the same pull requests and pushes, and each page says where and when they last ran on BlinkVM runners.
- Each page is generated from the tested code by [`scripts/build.mjs`](scripts/build.mjs), and CI fails if a page no longer matches its code. The harness has its own offline tests ([`tests/harness.test.mjs`](tests/harness.test.mjs)) for the failures it must catch: screenshots that are not images, cleanup it cannot confirm, workflow checks an `echo` could fool, and measurements that mix runs.

## Add a recipe

Copy a recipe folder, change `recipe.json` and the code, run `npm run recipe -- <name>`, then `npm run build`. Open a pull request. CI runs it against production when the pull request comes from this repository; for one from a fork, a maintainer runs it after review.

## License

[MIT](LICENSE)
