# Watch and control a sandbox desktop from your browser

Start an Xfce desktop in a sandbox and open it in any browser at a signed noVNC link, to watch an agent work or take over the mouse and keyboard.

**Done when:** it prints `VNC handshake: RFB 003.008`, read through the signed preview URL; run in a terminal, it also prints that link, which opens the desktop in your browser.

![The sandbox's Xfce desktop in a browser tab through noVNC, with a Mousepad window showing a note about the desktop](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 6 s | under $0.001 | TypeScript, Python | a BlinkVM key |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the desktop up for you to watch and use until you press Enter, or for 5 minutes, when the sandbox deletes itself; that sandbox costs $0.0576 an hour while it waits.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/live-desktop
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 6 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 6 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 httpx==0.29.0 websockets==17.4 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Watch and control a sandbox desktop from your browser" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/05-browser-and-computer-use/live-desktop/typescript
   3. npm install && node index.ts
   4. Done when: it prints `VNC handshake: RFB 003.008`, read through the signed preview URL; run in a terminal, it also prints that link, which opens the desktop in your browser.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { createInterface } from "node:readline/promises";
import { Sandbox } from "@blinkdotnew/blinkvm";

const note = `This Linux desktop runs in a BlinkVM sandbox.

Click and type here: noVNC sends your mouse and keyboard.
An agent driving it with xdotool shows up here live.
`;

// Xfce, xdotool, x11vnc and noVNC come with the template; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const start = (cmd: string) => sbx.commands.run(cmd, { background: true, envs: { DISPLAY: ":0" } });
  const waitFor = (check: string) => sbx.commands.run(`until ${check}; do sleep 0.2; done`, { timeoutMs: 60_000 });

  await start("Xvfb :0 -screen 0 1280x800x24 -nolisten tcp");
  await waitFor("xdpyinfo -display :0 > /dev/null 2>&1");
  await start("startxfce4");
  await waitFor("pgrep -x xfdesktop > /dev/null");
  await sbx.files.write("/home/user/Desktop/hello.txt", note);
  await start("mousepad /home/user/Desktop/hello.txt");

  // x11vnc shares the screen; noVNC turns it into a web page with a WebSocket on port 6080.
  await start("x11vnc -display :0 -forever -shared -nopw -rfbport 5900");
  await start("/opt/noVNC/utils/novnc_proxy --vnc localhost:5900 --listen 6080 --web /opt/noVNC");
  await waitFor("curl -sf http://localhost:6080/vnc.html > /dev/null");
  console.log("Xfce runs on a 1280x800 screen, streamed by noVNC on port 6080");

  // A signed URL for port 6080 only; autoconnect opens the desktop as soon as the page loads.
  const url = new URL(await sbx.ports.previewUrl(6080));
  url.pathname = "/vnc.html";
  url.searchParams.set("autoconnect", "true");
  url.searchParams.set("resize", "scale");

  const res = await fetch(url);
  const title = (await res.text()).match(/<title>(.*?)<\/title>/)?.[1];
  console.log(`The preview URL serves noVNC: HTTP ${res.status}, page title "${title}"`);

  // The page alone does not prove the stream works, so open noVNC's WebSocket through the same signed link and read
  // the VNC server's greeting. Errors never include the link, since it opens the desktop for anyone who has it.
  const greeting = await new Promise<string>((resolve, reject) => {
    const wsUrl = new URL(url);
    wsUrl.protocol = "wss:";
    wsUrl.pathname = "/websockify";
    const ws = new WebSocket(wsUrl, ["binary"]);
    ws.binaryType = "arraybuffer";
    const fail = (why: string) => {
      clearTimeout(timer);
      ws.close();
      reject(new Error(`VNC handshake failed: ${why}`));
    };
    const timer = setTimeout(() => fail("no greeting within 15 s"), 15_000);
    ws.onmessage = (e) => {
      clearTimeout(timer);
      ws.close();
      resolve(new TextDecoder().decode(e.data as ArrayBuffer));
    };
    ws.onerror = () => fail("the WebSocket did not open");
    ws.onclose = (e) => fail(`the WebSocket closed with code ${e.code}`);
  });
  if (!/^RFB \d{3}\.\d{3}\n$/.test(greeting)) throw new Error("VNC handshake failed: the server did not send an RFB greeting");
  console.log(`VNC handshake: ${greeting.trim()}`);
  // The link works for anyone who has it until it expires, so it is printed only to a terminal, never to logs.
  if (process.stdin.isTTY && process.stdout.isTTY) {
    console.log(`Open the desktop in your browser:\n${url}`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    await rl.question("The desktop deletes itself after 5 minutes; press Enter to delete it now ");
    rl.close();
  } else {
    console.log(`noVNC is served at https://${url.host}/vnc.html; run this in a terminal to get the signed link`);
  }
} finally {
  await sbx.kill();
  console.log("Sandbox deleted");
}
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-6d76fd5e24ee-a64d2e6ba1ffa776 is ready
Xfce runs on a 1280x800 screen, streamed by noVNC on port 6080
The preview URL serves noVNC: HTTP 200, page title "noVNC"
VNC handshake: RFB 003.008
noVNC is served at https://6080-h-6d76fd5e24ee-a64d2e6ba1ffa776.blinkvm.dev/vnc.html; run this in a terminal to get the signed link
Sandbox deleted
```

## How it works

- `Sandbox.create("desktop")` starts a microVM with Xfce, xdotool, x11vnc, noVNC, Chrome and Firefox; the recipe starts the virtual screen (`Xvfb`), the session and the stream with `commands.run(..., { background: true })`.
- `ports.previewUrl(6080)` (Python: `ports.preview_url`) signs a URL for that one port. Its `vnc.html` page with `autoconnect=true` opens the live desktop in any browser, with no VNC client to install. The recipe proves the stream works by opening noVNC's WebSocket through that link and reading the VNC server's `RFB 003.008` greeting.
- Run it in a terminal and it prints the signed link and keeps the sandbox up until you press Enter, or for 5 minutes, when it deletes itself. Anywhere else (CI, a log file) it prints only the host, because the link opens the desktop for anyone who has it, and deletes the sandbox at once.

## Next steps

- [Let Claude or an OpenAI model fill out a form on a Linux desktop](../computer-use/)
- [Screenshot and scrape a web page with Playwright, get PNG and JSON back](../browser-automation/)
- [Preview URLs and ports](https://blinkvm.dev/docs/sandboxes/ports/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
