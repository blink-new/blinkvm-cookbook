# Cache Docker layers between CI runs

Build a Docker image on a BlinkVM runner and reuse unchanged layers from the GitHub Actions cache on the next run.

**Done when:** the second run's log shows `[4/5] RUN npm ci --omit=dev` followed by `CACHED`.

![What the recipe prints](assets/output.svg)

| Runs in | Runner cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 15 s | under $0.002 | GitHub Actions | a private GitHub repository with the BlinkVM GitHub App installed |

Verified on BlinkVM runners in a private repository on 2026-12-18: the first build took 24 s; the second, on a fresh runner, took 15 s with every layer `CACHED`.

## Run it

1. Install the [BlinkVM GitHub App](https://blinkvm.dev/docs/runners/quickstart/) on a private repository.
2. Copy [`project/.github/workflows/build.yml`](project/.github/workflows/build.yml) into the same path in that repository, or make the same change in your own workflow. To try the whole example, copy the [`project/`](project/) folder as the repository's root.
3. Push. Done when the second run's log shows `[4/5] RUN npm ci --omit=dev` followed by `CACHED`.

## The code

### GitHub Actions: `project/.github/workflows/build.yml`

```yaml
name: Build image

on:
  push:
    branches: [main]
  pull_request:

jobs:
  build:
    runs-on: blink-4vcpu
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - uses: docker/build-push-action@v7
        with:
          context: .
          push: false
          tags: app:${{ github.sha }}
          # Layers are saved to and restored from the GitHub Actions cache, so the next run reuses them.
          cache-from: type=gha
          cache-to: type=gha,mode=max
```

### GitHub Actions: `project/Dockerfile`

```yaml
FROM node:24-slim
WORKDIR /app
# Dependencies first: this layer is reused from the cache until package-lock.json changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
CMD ["node", "src/server.js"]
```

## What you'll see

```text
Runner name: 'odr-154998509783-68ag5j'    (second run, a fresh microVM)
#6 importing cache manifest from gha:5001303260856988252
#6 DONE 0.7s
#7 [2/5] WORKDIR /app
#7 CACHED
#8 [3/5] COPY package.json package-lock.json ./
#8 CACHED
#9 [4/5] RUN npm ci --omit=dev
#9 CACHED
#10 [5/5] COPY src ./src
#10 CACHED
#11 exporting to GitHub Actions Cache
Job build succeeded in 15 s on runs-on: blink-4vcpu (first run: 24 s)
```

## How it works

- `docker/build-push-action` with `cache-to: type=gha,mode=max` saves every layer to the GitHub Actions cache, and `cache-from: type=gha` restores them on the next run, even though each BlinkVM runner is a fresh microVM.
- The Dockerfile copies `package.json` and `package-lock.json` before the source, so the `npm ci` layer is reused until the lockfile changes.
- `blink-4vcpu` gives Buildx four vCPUs; the same workflow runs on `blink` (2 vCPUs) or `blink-8vcpu`.

## Next steps

- [Move a GitHub Actions job to a BlinkVM runner in one line](../one-line-switch/)
- [Docker Buildx layer cache guide](https://blinkvm.dev/docs/runners/guides/docker-buildx-layer-cache/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Move this repository's GitHub Actions jobs to BlinkVM runners, following the BlinkVM cookbook recipe "Cache Docker layers between CI runs".
1. Check that the repository is private and that the BlinkVM GitHub App is installed on it (https://blinkvm.dev/docs/runners/quickstart/). If it is not, stop and tell me.
2. Use https://github.com/blink-new/blinkvm-cookbook/blob/main/10-ci-runners/docker-layer-cache/project/.github/workflows/build.yml as the reference.
3. In my workflows, change `runs-on: ubuntu-latest` to `runs-on: blink` (or a bigger label from https://blinkvm.dev/docs/runners/labels/). Change nothing else.
4. Push a branch and open a pull request. Done when: the second run's log shows `[4/5] RUN npm ci --omit=dev` followed by `CACHED`.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
