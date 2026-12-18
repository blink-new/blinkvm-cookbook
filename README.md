# BlinkVM Cookbook

Runnable recipes for [BlinkVM](https://blinkvm.dev): sandboxes (Linux microVMs for AI agents that start in under a second) and GitHub Actions runners. 4 recipes, 6 programs in TypeScript and Python, every one run against production on every change.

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

### [CI runners](10-ci-runners/)

Run GitHub Actions jobs on BlinkVM runners by changing one line, and keep Docker layers cached between runs.

- [Move a GitHub Actions job to a BlinkVM runner in one line](10-ci-runners/one-line-switch/): Change `runs-on` from `ubuntu-latest` to `blink`, and the same job runs on a fresh BlinkVM microVM. <sub>GitHub Actions</sub>
- [Cache Docker layers between CI runs](10-ci-runners/docker-layer-cache/): Build a Docker image on a BlinkVM runner and reuse unchanged layers from the GitHub Actions cache on the next run. <sub>GitHub Actions</sub>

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
