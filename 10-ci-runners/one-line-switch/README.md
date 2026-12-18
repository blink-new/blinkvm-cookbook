# Move a GitHub Actions job to a BlinkVM runner in one line

Change `runs-on` from `ubuntu-latest` to `blink`, and the same job runs on a fresh BlinkVM microVM.

**Done when:** the job's log shows `Runner name` starting with `blink` and `pass 3`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| not measured yet | not measured yet | GitHub Actions | a BlinkVM key, a private GitHub repository with the BlinkVM GitHub App installed |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **GitHub Actions** (a GitHub repository)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/10-ci-runners/one-line-switch/project
   uv run ../../../tests/check_workflow.py .github/workflows/ci.yml && npm ci --no-audit --no-fund && npm test
   ```

## The code

### GitHub Actions: `project/.github/workflows/ci.yml`

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: blink # was: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - run: npm test
```

### GitHub Actions: `project/test/slugify.test.js`

```yaml
import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "../src/slugify.js";

test("lower-cases and joins words with dashes", () => assert.equal(slugify("Hello, World!"), "hello-world"));
test("drops accents", () => assert.equal(slugify("Crème brûlée"), "creme-brulee"));
test("trims leading and trailing dashes", () => assert.equal(slugify("  --Ship it--  "), "ship-it"));
```

## What you'll see

Not recorded yet: run `npm run recipe -- one-line-switch` from the cookbook root.

## How it works

- Install the [BlinkVM GitHub App](https://blinkvm.dev/docs/runners/quickstart/) on a private repository, then change one line: `runs-on: blink`. Nothing else in the workflow changes.
- Each job gets its own fresh microVM with the tools GitHub's Ubuntu runner has, and it is deleted when the job ends. Bigger labels: `blink-4vcpu`, `blink-8vcpu`, `blink-16vcpu`, and `blink-arm64` for Arm.
- Billing is per second while the job runs. To go back, change the line back to `ubuntu-latest`.

## Next steps

- [Cache Docker layers between CI runs](../docker-layer-cache/)
- [Runner labels and sizes](https://blinkvm.dev/docs/runners/labels/)
- [The CI runners quickstart](https://blinkvm.dev/docs/runners/quickstart/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Move a GitHub Actions job to a BlinkVM runner in one line" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/10-ci-runners/one-line-switch/project
3. uv run ../../../tests/check_workflow.py .github/workflows/ci.yml && npm ci --no-audit --no-fund && npm test
4. Done when: the job's log shows `Runner name` starting with `blink` and `pass 3`.
Then explain how project/.github/workflows/ci.yml works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)).</sub>
