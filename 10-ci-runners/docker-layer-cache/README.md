# Cache Docker layers between CI runs

Build a Docker image on a BlinkVM runner and reuse unchanged layers from the GitHub Actions cache on the next run.

**Done when:** the second run's log shows `[4/5] RUN npm ci --omit=dev` followed by `CACHED`.

![In one run, a second build on a fresh BlinkVM runner found every layer the first build cached (WORKDIR /app: CACHED, COPY package.json: CACHED, RUN npm ci --omit=dev: CACHED, COPY src ./src: CACHED) and finished in 13 s instead of 27 s](assets/card.svg)

| Job takes | Runner cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 25 s | under $0.002 | GitHub Actions | a private GitHub repository with the BlinkVM GitHub App installed |

Verified on BlinkVM runners in this repository on 2026-12-18 ([run](https://github.com/blink-new/blinkvm-cookbook/actions/runs/50365511714)): in one run, the first build took 27 s, and a second build on a fresh runner took 13 s with every layer `CACHED`.

## Run it

1. Install the [BlinkVM GitHub App](https://blinkvm.dev/docs/runners/quickstart/) on a private repository.
2. Copy [`.github/workflows/build.yml`](project/.github/workflows/build.yml) to `.github/workflows/build.yml` at the root of that repository, or make the same change in your own workflow. To try the whole example, copy everything in [`project/`](project/) to the repository's root.
3. Push to `main` or open a pull request (the workflow runs on both), and wait for that run to finish: it saves the cache. Then push again (an empty commit is enough): the second run starts on a fresh runner and reuses the cache. Done when the second run's log shows `[4/5] RUN npm ci --omit=dev` followed by `CACHED`.

## The code

### GitHub Actions: `project/.github/workflows/build.yml`

`project/.github/workflows/build.yml`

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

`project/Dockerfile`

```dockerfile
FROM node:24-slim
WORKDIR /app
# Dependencies first: this layer is reused from the cache until package-lock.json changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
CMD ["node", "src/server.js"]
```

## What you'll see on a BlinkVM runner

```text
Runner name: 'odr-155378884909-uwv7ur'    (second build in the same run, a fresh microVM)
#6 importing cache manifest from gha:12073120743129405656
#6 DONE 0.3s
#7 [4/5] RUN npm ci --omit=dev
#7 CACHED
#8 [2/5] WORKDIR /app
#8 CACHED
#9 [3/5] COPY package.json package-lock.json ./
#9 CACHED
#10 [5/5] COPY src ./src
#10 CACHED
The npm ci layer came from the cache on odr-155378884909-uwv7ur
Second build succeeded in 13 s on runs-on: blink-4vcpu (first build: 27 s)
```

This is the log of the verified run on 2026-12-18. Every push to main also runs the example project on BlinkVM runners in this repository ([`runners.yml`](../../.github/workflows/runners.yml)), and every pull request from this repository checks this workflow's runner label and steps and runs the example project's own commands.

## How it works

- `docker/build-push-action` with `cache-to: type=gha,mode=max` saves every layer to the GitHub Actions cache, and `cache-from: type=gha` restores them on the next run, even though each BlinkVM runner is a fresh microVM.
- The Dockerfile copies `package.json` and `package-lock.json` before the source, so the `npm ci` layer is reused until either of them changes.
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
3. In the workflow that builds my Docker image, run the job on `runs-on: blink-4vcpu`, build with `docker/setup-buildx-action` and `docker/build-push-action`, and add `cache-from: type=gha` and `cache-to: type=gha,mode=max`, exactly as in the reference workflow. Make sure the Dockerfile copies the dependency manifest and installs dependencies before copying the source.
4. Push a branch and open a pull request. Wait for the first run to finish: it builds every layer and saves them to the cache.
5. Push a second commit to the branch (an empty commit is enough) and wait for that run. Done when: the second run's log shows `[4/5] RUN npm ci --omit=dev` followed by `CACHED`.
```

</details>

<sub>CI checks this workflow on pull requests from this repository and on every push to main, and every push to main runs the example project on BlinkVM runners; last verified there on 2026-12-18 ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
