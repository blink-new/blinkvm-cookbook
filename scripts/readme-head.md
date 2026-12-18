# BlinkVM Cookbook

Runnable recipes for [BlinkVM](https://blinkvm.dev): sandboxes (Linux microVMs for AI agents) and GitHub Actions runners. {{RECIPES}} recipes: {{PROGRAMS}}. Every program runs against production BlinkVM on every pull request and push; the workflows are checked on every change and verified on BlinkVM runners.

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
