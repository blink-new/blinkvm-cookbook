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
