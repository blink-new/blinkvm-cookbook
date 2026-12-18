# Move a GitHub Actions job to a BlinkVM runner in one line

Change `runs-on` from `ubuntu-latest` to `blink`, and the same job runs on a fresh BlinkVM microVM.

**Done when:** the job runs on a BlinkVM runner (its log shows `Runner name: 'odr-…'`) and `npm test` prints `pass 3`.

![The workflow's only change: runs-on: ubuntu-latest became runs-on: blink. On the BlinkVM runner, 3 of 3 tests passed](assets/card.svg)

| Job takes | Runner cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 9 s | under $0.001 | GitHub Actions | a private GitHub repository with the BlinkVM GitHub App installed |

Verified on BlinkVM runners in this repository on 2026-12-18 ([run](https://github.com/blink-new/blinkvm-cookbook/actions/runs/50365511714)): the job ran on runner `odr-155378457541-alcg5t` and took 9 s, 28 s from `workflow_dispatch` to green.

## Run it

1. Install the [BlinkVM GitHub App](https://blinkvm.dev/docs/runners/quickstart/) on a private repository.
2. Copy [`.github/workflows/ci.yml`](project/.github/workflows/ci.yml) to `.github/workflows/ci.yml` at the root of that repository, or make the same change in your own workflow. To try the whole example, copy everything in [`project/`](project/) to the repository's root.
3. Push to `main` or open a pull request: the workflow runs on both. Done when the job runs on a BlinkVM runner (its log shows `Runner name: 'odr-…'`) and `npm test` prints `pass 3`.

## The code

### GitHub Actions: `project/.github/workflows/ci.yml`

`project/.github/workflows/ci.yml`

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

`project/test/slugify.test.js`

```js
import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "../src/slugify.js";

test("lower-cases and joins words with dashes", () => assert.equal(slugify("Hello, World!"), "hello-world"));
test("drops accents", () => assert.equal(slugify("Crème brûlée"), "creme-brulee"));
test("trims leading and trailing dashes", () => assert.equal(slugify("  --Ship it--  "), "ship-it"));
```

## What you'll see on a BlinkVM runner

```text
Runner name: 'odr-155378457541-alcg5t'
Run actions/checkout@v7
Run actions/setup-node@v7
Run npm ci
Run npm test
✔ lower-cases and joins words with dashes (1.674131ms)
✔ drops accents (0.559427ms)
✔ trims leading and trailing dashes (0.128596ms)
ℹ tests 3
ℹ pass 3
```

This is the log of the verified run on 2026-12-18. Every push to main also runs the example project on BlinkVM runners in this repository ([`runners.yml`](../../.github/workflows/runners.yml)), and every pull request from this repository checks this workflow's runner label and steps and runs the example project's own commands.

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
Move this repository's GitHub Actions jobs to BlinkVM runners, following the BlinkVM cookbook recipe "Move a GitHub Actions job to a BlinkVM runner in one line".
1. Check that the repository is private and that the BlinkVM GitHub App is installed on it (https://blinkvm.dev/docs/runners/quickstart/). If it is not, stop and tell me.
2. Use https://github.com/blink-new/blinkvm-cookbook/blob/main/10-ci-runners/one-line-switch/project/.github/workflows/ci.yml as the reference.
3. In my workflows, change `runs-on: ubuntu-latest` to `runs-on: blink` (or a bigger label from https://blinkvm.dev/docs/runners/labels/). Change nothing else.
4. Push a branch and open a pull request. Done when: the jobs you changed pass on a BlinkVM runner (their logs show a runner name starting with `odr-`).
```

</details>

<sub>CI checks this workflow on pull requests from this repository and on every push to main, and every push to main runs the example project on BlinkVM runners; last verified there on 2026-12-18 ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
