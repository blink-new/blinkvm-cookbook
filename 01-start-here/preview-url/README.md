# Share a web server from a sandbox with an expiring HTTPS link

Serve a page on port 3000, fetch it over HTTPS and see exactly when the signed link expires.

**Done when:** it prints `HTTP 200 — Hello from port 3000` and the link’s expiry time.

![A live page saying “Hello from port 3000” above a sunset over a mountain lake.](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 3–4 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/preview-url
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 3 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 4 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 httpx==0.29.0 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Share a web server from a sandbox with an expiring HTTPS link" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/01-start-here/preview-url/typescript
   3. npm install && node index.ts
   4. Done when: it prints `HTTP 200 — Hello from port 3000` and the link’s expiry time.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox } from "@blinkdotnew/blinkvm";
import { checkPreview } from "./check.ts";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  await sbx.files.write("/home/user/site/index.html", await readFile("../index.html"));
  await sbx.commands.run("python3 -m http.server 3000 --directory /home/user/site", {
    background: true,
  });
  await sbx.commands.run("curl -fsS --retry 10 --retry-connrefused --retry-delay 1 localhost:3000 -o /dev/null");

  // Request the URL and its exact expiry together.
  let link;
  try {
    link = await sbx.native.ports.token(3000, { ttlSeconds: 60 });
  } catch {
    // Network errors can contain the full signed URL.
    throw new Error("Could not create the port 3000 preview");
  }
  const { host, url, expiresAt } = link;
  console.log(`Preview host: ${host}`);
  console.log(await checkPreview(url));
  console.log(`Link expires: ${expiresAt}`);

  if (process.argv.includes("--share")) {
    console.log(`Open this link within a minute: ${url}`);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
```

Also used: [`typescript/check.ts`](typescript/check.ts).

The other variant:

- **Python**: [`python/main.py`](python/main.py), [`python/check.py`](python/check.py)

## What you'll see

```text
Sandbox h-fe73c71d4011-710bfdfc2a67a83b is ready
Preview host: 3000-h-fe73c71d4011-710bfdfc2a67a83b.blinkvm.dev
HTTP 200 — Hello from port 3000
Link expires: 2026-12-18T12:47:16.000Z
```

## How it works

- `files.write` copies [the page](index.html) into a directory of its own. `commands.run` starts Python’s HTTP server in the background, then curl checks that it answers.
- `native.ports.token` in TypeScript and `POST /preview-urls` in Python return both the signed URL and `expiresAt`. For the URL alone, use `ports.previewUrl(3000)` or `ports.preview_url(3000)`.
- The program fetches the signed URL, prints the heading and closes the sandbox. It keeps the signature out of logs by default.

<details><summary>More details</summary>

- Run `node index.ts --share` or `uv run main.py --share` to print the full link and keep the server running for a minute. Anyone with the link can open it until it expires or you stop the sandbox.

</details>

## Next steps

- [Build a template with a ready-checked server](../../09-templates/custom-template/)
- [Ports and preview URLs](https://blinkvm.dev/docs/sandboxes/ports/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
