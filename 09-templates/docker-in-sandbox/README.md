# Run Docker containers inside a sandbox

Run BusyBox, build a second image from a Dockerfile and check the exit status of both containers before removing them.

**Done when:** the image prints `Hello from my image` and `docker ps -a` shows both `base` and `greeting` as `Exited (0)`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/docker-in-sandbox/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/09-templates/docker-in-sandbox/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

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

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time

from blinkvm import Sandbox, SandboxError


def start_docker():
    for attempt in range(1, 4):
        try:
            return Sandbox.create("docker", timeout=300)
        except SandboxError as error:
            # A team's first start can return 503 while the template is being prepared.
            if error.status != 503 or attempt == 3:
                raise
            time.sleep(error.retry_after or 5)


with start_docker() as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    base = sbx.commands.run("docker run --name base busybox:1.37.0 echo Hello from BusyBox")
    print(base.stdout.strip())

    directory = "/home/user/greeting"
    sbx.files.write(f"{directory}/message.txt", "Hello from my image\n")
    sbx.files.write(
        f"{directory}/Dockerfile",
        """FROM busybox:1.37.0
COPY message.txt /message.txt
CMD ["cat", "/message.txt"]
""",
    )
    sbx.commands.run(f"docker build -t demo:v1 {directory}")
    greeting = sbx.commands.run("docker run --name greeting demo:v1")
    print(greeting.stdout.strip())

    listing = sbx.commands.run("docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'")
    print(listing.stdout.strip())
    sbx.commands.run("docker rm base greeting && docker image rm demo:v1")
```

## What you'll see

```text
Sandbox h-065f937bf707-1d42c32e9585f427 is ready
Hello from BusyBox
Hello from my image
greeting demo:v1 Exited (0) Less than a second ago
base busybox:1.37.0 Exited (0) 1 second ago
```

## How it works

- `Sandbox.create` starts the `docker` template with its daemon running. A team’s first start can take a minute. If it returns HTTP 503, wait and retry.
- `commands.run` starts BusyBox. `files.write` puts a Dockerfile and a message in a separate directory so the build sees only those files.
- `docker build` copies the message into the image. `docker run` starts a container that reads it back.
- `docker ps -a` includes stopped containers. Check both exit codes before removing the containers and image. Deleting the sandbox also removes its Docker data.

## Next steps

- [Start a sandbox from any public Docker image](../any-docker-image/)
- [Browse ready-made templates](https://blinkvm.dev/docs/sandboxes/templates/gallery/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run Docker containers inside a sandbox" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/09-templates/docker-in-sandbox/typescript
3. npm install && node index.ts
4. Done when: the image prints `Hello from my image` and `docker ps -a` shows both `base` and `greeting` as `Exited (0)`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>This recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
