# BlinkVM Cookbook

Runnable recipes for [BlinkVM](https://blinkvm.dev): sandboxes (Linux microVMs for AI agents) and GitHub Actions runners. {{RECIPES}} recipes: {{PROGRAMS}}. Every program runs against production BlinkVM on every pull request from this repository and every push to `main`; the workflows are checked on the same pull requests and pushes and were verified on BlinkVM runners.

**Browse them with pictures and search at [blinkvm.dev/cookbook](https://blinkvm.dev/cookbook/).** Coding agents can start from [llms.txt](llms.txt), which links every recipe and its code.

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
