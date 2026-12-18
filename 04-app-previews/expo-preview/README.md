# Preview an Expo app in the browser

Edit an Expo Router screen and open a water tracker built with React Native at a signed web URL.

**Done when:** it prints `Add a glass: 5 of 8 glasses → 6 of 8 glasses` and the preview host. Open the link and tap **Add a glass** to fill the next bar.

![Water tracker shows five filled blue bars out of eight and a green Add a glass button.](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 30 s | under $0.001 | TypeScript, Python | a BlinkVM key |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview running for you to try for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/expo-preview
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 30 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 30 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Preview an Expo app in the browser" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/expo-preview/typescript
   3. npm install && node index.ts
   4. Done when: it prints `Add a glass: 5 of 8 glasses → 6 of 8 glasses` and the preview host. Open the link and tap **Add a glass** to fill the next bar.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";
import { checkPreview } from "./check.ts";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const sbx = await start("expo");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const app = "/home/user/app/src/app";
  await sbx.files.write(app + "/_layout.tsx", 'export { Slot as default } from "expo-router";');
  await sbx.files.write(app + "/index.tsx", await readFile(new URL("../screen.tsx", import.meta.url)));

  let url: URL;
  try {
    url = new URL(await sbx.ports.previewUrl(8081));
  } catch {
    throw new Error("Could not create the preview link");
  }
  console.log(await checkPreview(url, start));
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
```

Also used: [`typescript/check.ts`](typescript/check.ts), [`screen.tsx`](screen.tsx), [`browser.py`](browser.py).

The other variant:

- **Python**: [`python/main.py`](python/main.py), [`python/check.py`](python/check.py), [`screen.tsx`](screen.tsx), [`browser.py`](browser.py)

## What you'll see

```text
Sandbox h-fe73c71d4011-7927a1def1fe133f is ready
Browser sandbox h-6d76fd5e24ee-ff97ca453198e6ae is ready
Add a glass: 5 of 8 glasses → 6 of 8 glasses
Preview host: 8081-h-fe73c71d4011-7927a1def1fe133f.blinkvm.dev
```

## How it works

- `Sandbox.create("expo")` starts Metro on port 8081. A team's first start can take a minute, so the script retries HTTP 503 responses.
- `files.write` replaces the sample tabs with an Expo Router `Slot` and writes the home screen in `src/app/index.tsx`.
- `ports.previewUrl` (Python `ports.preview_url`) signs the link. Chromium in a `playwright` sandbox gives Metro up to 90 seconds to load the page, clicks **Add a glass** and checks that the count increases from 5 to 6.

<details><summary>More details</summary>

- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.

</details>

## Next steps

- [Turn a prompt into a running web app with a live preview](../prompt-to-app/)
- [Explore the template gallery](https://blinkvm.dev/docs/sandboxes/templates/gallery/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
