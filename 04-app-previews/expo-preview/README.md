# Preview an Expo app in the browser

Edit an Expo Router screen and open a water tracker built with React Native at a signed web URL.

**Done when:** it prints `Expo served: Water tracker` and the preview host. Open the link and tap **Add a glass** to fill the next bar.

![Water tracker shows five filled blue bars out of eight and a green Add a glass button.](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | TypeScript, Python | a BlinkVM key |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the preview open so you can open it for 60 s, which adds 60 s and about $0.0010.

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

3. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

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
  await sbx.files.write(app + "/index.tsx", `import { useState } from "react";
import { Pressable, Text, View } from "react-native";

export default function Home() {
  const [glasses, setGlasses] = useState(5);
  return <View style={{flex:1, backgroundColor:"#E9F2FE", alignItems:"center", justifyContent:"center"}}>
    <View style={{width:"90%", maxWidth:430, backgroundColor:"#112E52", borderRadius:32, padding:32, gap:22}}>
      <Text style={{color:"#A2C6EF", fontWeight:"700", letterSpacing:3}}>TODAY</Text>
      <Text style={{color:"white", fontWeight:"700", fontSize:40}}>Water tracker</Text>
      <Text style={{color:"#C7DDF6", fontSize:22}}>{glasses} of 8 glasses</Text>
      <View style={{flexDirection:"row", gap:8, height:128, marginVertical:10}}>
        {Array.from({length:8}, (_, i) => <View key={i} style={{
          flex:1, borderRadius:20, backgroundColor:i < glasses ? "#6CD9FD" : "#2C4A70"
        }} />)}
      </View>
      <Pressable accessibilityRole="button" onPress={() => setGlasses(glasses === 8 ? 0 : glasses + 1)}
        style={{backgroundColor:"#C9F8AC", padding:18, borderRadius:28}}>
        <Text style={{textAlign:"center", color:"#112E52", fontWeight:"700", fontSize:18}}>
          {glasses === 8 ? "Start over" : "Add a glass"}
        </Text>
      </Pressable>
    </View>
  </View>;
}`);

  const url = new URL(await sbx.ports.previewUrl(8081));
  const deadline = Date.now() + 90_000;
  let title;
  while (!title && Date.now() < deadline) {
    const page = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const html = page?.ok ? await page.text() : "";
    if (html.includes("expo-router/entry.bundle")) title = html.match(/>(Water tracker)</)?.[1];
    if (!title) await sleep(2000);
  }
  if (!title) throw new Error("Metro did not serve the new screen");
  console.log("Expo served:", title);
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
```

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import re
import sys
import time
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

from blinkvm import Sandbox, SandboxError


def start(template):
    # The first start of a template can return 503 while it warms up.
    deadline = time.monotonic() + 75
    while True:
        try:
            return Sandbox.create(template, timeout=300)
        except SandboxError as error:
            if error.status != 503 or time.monotonic() >= deadline:
                raise
            time.sleep(3)


with start("expo") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    app = "/home/user/app/src/app"
    sbx.files.write(app + "/_layout.tsx", 'export { Slot as default } from "expo-router";')
    sbx.files.write(app + "/index.tsx", '''import { useState } from "react";
import { Pressable, Text, View } from "react-native";

export default function Home() {
  const [glasses, setGlasses] = useState(5);
  return <View style={{flex:1, backgroundColor:"#E9F2FE", alignItems:"center", justifyContent:"center"}}>
    <View style={{width:"90%", maxWidth:430, backgroundColor:"#112E52", borderRadius:32, padding:32, gap:22}}>
      <Text style={{color:"#A2C6EF", fontWeight:"700", letterSpacing:3}}>TODAY</Text>
      <Text style={{color:"white", fontWeight:"700", fontSize:40}}>Water tracker</Text>
      <Text style={{color:"#C7DDF6", fontSize:22}}>{glasses} of 8 glasses</Text>
      <View style={{flexDirection:"row", gap:8, height:128, marginVertical:10}}>
        {Array.from({length:8}, (_, i) => <View key={i} style={{
          flex:1, borderRadius:20, backgroundColor:i < glasses ? "#6CD9FD" : "#2C4A70"
        }} />)}
      </View>
      <Pressable accessibilityRole="button" onPress={() => setGlasses(glasses === 8 ? 0 : glasses + 1)}
        style={{backgroundColor:"#C9F8AC", padding:18, borderRadius:28}}>
        <Text style={{textAlign:"center", color:"#112E52", fontWeight:"700", fontSize:18}}>
          {glasses === 8 ? "Start over" : "Add a glass"}
        </Text>
      </Pressable>
    </View>
  </View>;
}''')

    url = urlsplit(sbx.ports.preview_url(8081))
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        try:
            with urlopen(url.geturl(), timeout=20) as page:
                html = page.read().decode()
                title = re.search(">(Water tracker)<", html)
                if title and "expo-router/entry.bundle" in html:
                    break
        except (URLError, TimeoutError):
            pass
        time.sleep(2)
    else:
        raise RuntimeError("Metro did not serve the new screen")
    print("Expo served:", title.group(1))
    print("Preview host:", url.netloc)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
```

</details>

## What you'll see

```text
Sandbox h-fe73c71d4011-eb761425556d9816 is ready
Expo served: Water tracker
Preview host: 8081-h-fe73c71d4011-eb761425556d9816.blinkvm.dev
```

## How it works

- `Sandbox.create("expo")` starts Metro on port 8081. We measured 11–15 seconds for the full script, including startup, in automated runs. A team's first start can take a minute, so the script retries HTTP 503 responses.
- `files.write` replaces the sample tabs with an Expo Router `Slot` and writes the home screen in `src/app/index.tsx`.
- `ports.previewUrl` (Python `ports.preview_url`) signs the link. The script gives Metro up to 90 seconds to serve HTML with the new heading and the Expo Router bundle.
- In a terminal the script prints the signed URL and keeps the sandbox running for 60 seconds. Anyone with the full link can open it until cleanup. Redirected output includes only the host.

## Next steps

- [Share a live React preview](../live-app-preview/)
- [Explore the template gallery](https://blinkvm.dev/docs/sandboxes/templates/gallery/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Preview an Expo app in the browser" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/expo-preview/typescript
3. npm install && node index.ts
4. Done when: it prints `Expo served: Water tracker` and the preview host. Open the link and tap **Add a glass** to fill the next bar.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
