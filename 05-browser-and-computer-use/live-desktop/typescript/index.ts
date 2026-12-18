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
