# Cache Docker layers between CI runs

Build a Docker image on a BlinkVM runner and reuse unchanged layers from the GitHub Actions cache on the next run.

**Done when:** the second run's build log shows the `npm ci` layer as `CACHED`.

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
   cd blinkvm-cookbook/10-ci-runners/docker-layer-cache/project
   uv run ../../../tests/check_workflow.py .github/workflows/build.yml && docker build -t cookbook-cache-demo . 2>&1 | tail -3
   ```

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

Not recorded yet: run `npm run recipe -- docker-layer-cache` from the cookbook root.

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
Run the BlinkVM cookbook recipe "Cache Docker layers between CI runs" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/10-ci-runners/docker-layer-cache/project
3. uv run ../../../tests/check_workflow.py .github/workflows/build.yml && docker build -t cookbook-cache-demo . 2>&1 | tail -3
4. Done when: the second run's build log shows the `npm ci` layer as `CACHED`.
Then explain how project/.github/workflows/build.yml works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)).</sub>
