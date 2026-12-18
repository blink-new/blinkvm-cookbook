# Run Docker containers inside a sandbox

Run BusyBox, build a second image from a Dockerfile and check the exit status of both containers before removing them.

**Done when:** the image prints `Hello from my image` and `docker ps -a` shows both `base` and `greeting` as `Exited (0)`.

![Docker ran inside one sandbox: container greeting from demo:v1 printed “Hello from my image” and Exited (0); container base from busybox:1.37.0 printed “Hello from BusyBox” and Exited (0)](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 5 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/docker-in-sandbox
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 5 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 5 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Run Docker containers inside a sandbox" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/09-templates/docker-in-sandbox/typescript
   3. npm install && node index.ts
   4. Done when: the image prints `Hello from my image` and `docker ps -a` shows both `base` and `greeting` as `Exited (0)`.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

async function startDocker() {
  for (let attempt = 1; ; attempt++) {
    try {
      return await Sandbox.create("docker", { timeoutMs: 5 * 60_000 });
    } catch (error) {
      // A team's first start can return 503 while the template is being prepared.
      if (!(error instanceof SandboxError) || error.status !== 503 || attempt === 3) throw error;
      await sleep((error.retryAfter ?? 5) * 1000);
    }
  }
}

const sbx = await startDocker();
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const base = await sbx.commands.run("docker run --name base busybox:1.37.0 echo Hello from BusyBox");
  console.log(base.stdout.trim());

  const dir = "/home/user/greeting";
  await sbx.files.write(`${dir}/message.txt`, "Hello from my image\n");
  await sbx.files.write(`${dir}/Dockerfile`, `FROM busybox:1.37.0
COPY message.txt /message.txt
CMD ["cat", "/message.txt"]
`);
  await sbx.commands.run(`docker build -t demo:v1 ${dir}`);
  const greeting = await sbx.commands.run("docker run --name greeting demo:v1");
  console.log(greeting.stdout.trim());

  const list = await sbx.commands.run("docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'");
  console.log(list.stdout.trim());
  await sbx.commands.run("docker rm base greeting && docker image rm demo:v1");
} finally {
  await sbx.kill();
}
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-e0ade5eb6150-530efc00c79d7d22 is ready
Hello from BusyBox
Hello from my image
greeting demo:v1 Exited (0) Less than a second ago
base busybox:1.37.0 Exited (0) 1 second ago
```

## How it works

- `Sandbox.create` starts the `docker` template with its daemon running. A team’s first start can take a minute. If it returns HTTP 503, wait and retry.
- `commands.run` starts BusyBox. `files.write` puts a Dockerfile and a message in a separate directory so the build sees only those files.
- `docker build` copies the message into the image. `docker run` starts a container that reads it back.

<details><summary>More details</summary>

- `docker ps -a` includes stopped containers. Check both exit codes before removing the containers and image. Deleting the sandbox also removes its Docker data.

</details>

## Next steps

- [Start a sandbox from any public Docker image](../any-docker-image/)
- [Browse ready-made templates](https://blinkvm.dev/docs/sandboxes/templates/gallery/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
