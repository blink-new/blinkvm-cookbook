## How every recipe is tested

- [`tests/run.mjs`](tests/run.mjs) runs every TypeScript and Python program against production BlinkVM on every pull request and every push to `main`. The GitHub Actions workflows in [10-ci-runners](10-ci-runners/) are checked on every change; each page says where and when they last ran on BlinkVM runners.
- A run passes only when the program exits cleanly, its output matches the patterns in its `recipe.json`, and it left nothing behind. The runner records every sandbox, template, volume and secret the recipe's own create calls returned, checks each by id afterwards, and deletes and fails anything left over.
- CI has no model keys. A recipe that calls Claude or an OpenAI model runs against a stand-in that gives the same fixed reply every time ([`tests/mock-llm.mjs`](tests/mock-llm.mjs)), and the runner checks that the sandbox's real output reached the model. Everything that happens in the sandbox runs for real.
- No model key yourself? `npm run recipe -- <name>` in the repo root runs any recipe with that same fixed reply, so every recipe runs with only a BlinkVM key.
- Each page is generated from the tested code by [`scripts/build.mjs`](scripts/build.mjs), and CI fails if a page no longer matches its code.

## Add a recipe

Copy a recipe folder, change `recipe.json` and the code, run `npm run recipe -- <name>`, then `npm run build`. Open a pull request: CI runs it against production.

## License

[MIT](LICENSE)
