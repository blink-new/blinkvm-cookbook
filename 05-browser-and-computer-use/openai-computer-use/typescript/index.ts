import OpenAI from "openai";
import { writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

const openai = new OpenAI(); // reads OPENAI_API_KEY
const task = "In the text editor on the screen, write a shopping list with milk, eggs and bread, one per line, and save it.";
const BUTTONS: Record<string, number> = { left: 1, wheel: 2, right: 3, back: 8, forward: 9 };
// The model names keys like a keyboard (CTRL, ENTER); xdotool wants X key names.
const KEYS: Record<string, string> = {
  ENTER: "Return", ESC: "Escape", SPACE: "space", BACKSPACE: "BackSpace", TAB: "Tab", DELETE: "Delete",
  CTRL: "ctrl", SHIFT: "shift", ALT: "alt", OPTION: "alt", META: "super", CMD: "super",
  ARROWUP: "Up", ARROWDOWN: "Down", ARROWLEFT: "Left", ARROWRIGHT: "Right", PAGEUP: "Page_Up", PAGEDOWN: "Page_Down",
};
const xKey = (k: string) => KEYS[k.toUpperCase()] ?? (k.length === 1 ? k.toLowerCase() : k);

// An Xfce desktop with xdotool; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const sh = (cmd: string, envs: Record<string, string> = {}) =>
    sbx.commands.run(cmd, { envs: { DISPLAY: ":0", ...envs }, timeoutMs: 60_000 });
  const start = (cmd: string) => sbx.commands.run(cmd, { background: true, envs: { DISPLAY: ":0" } });
  await start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp");
  await sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done");
  await start("startxfce4");
  await sh("until pgrep -x xfdesktop > /dev/null; do sleep 0.2; done");
  await sbx.files.write("/home/user/Desktop/groceries.txt", "");
  await start("mousepad /home/user/Desktop/groceries.txt");
  await sh("until xdotool search --onlyvisible --name 'groceries.txt' > /dev/null; do sleep 0.2; done");
  console.log("Mousepad shows an empty groceries.txt on a 1024x768 desktop");

  const screenshot = async () => {
    await sh("scrot -o /tmp/screen.png");
    return Buffer.from(await sbx.files.read("/tmp/screen.png", { format: "bytes" }));
  };
  // Runs one computer action with xdotool. Coordinates are screen pixels, as the screenshots are.
  const act = async (a: any) => {
    if (a.keys?.length && a.type !== "keypress") throw new Error(`held keys on ${a.type} are not supported`);
    const xy = (x: number, y: number) => `${Math.round(x)} ${Math.round(y)}`;
    if (a.type === "click") await sh(`xdotool mousemove ${xy(a.x, a.y)} click ${BUTTONS[a.button] ?? 1}`);
    else if (a.type === "double_click") await sh(`xdotool mousemove ${xy(a.x, a.y)} click --repeat 2 1`);
    else if (a.type === "move") await sh(`xdotool mousemove ${xy(a.x, a.y)}`);
    else if (a.type === "drag") {
      const [first, ...rest] = a.path as { x: number; y: number }[];
      await sh(`xdotool mousemove ${xy(first.x, first.y)} mousedown 1 ${rest.map((p) => `mousemove ${xy(p.x, p.y)}`).join(" ")} mouseup 1`);
    } else if (a.type === "scroll") {
      const [dy, dx] = [Math.round(a.scroll_y / 100), Math.round(a.scroll_x / 100)];
      if (dy) await sh(`xdotool mousemove ${xy(a.x, a.y)} click --repeat ${Math.abs(dy)} ${dy > 0 ? 5 : 4}`);
      if (dx) await sh(`xdotool mousemove ${xy(a.x, a.y)} click --repeat ${Math.abs(dx)} ${dx > 0 ? 7 : 6}`);
    } else if (a.type === "keypress") await sh('xdotool key -- "$KEYS"', { KEYS: a.keys.map(xKey).join("+") });
    else if (a.type === "type") {
      // xdotool types "\n" as a key most apps ignore, so press Return between lines.
      for (const [i, line] of String(a.text).split("\n").entries()) {
        if (i > 0) await sh("xdotool key Return");
        if (line) await sh('xdotool type --delay 20 -- "$LINE"', { LINE: line });
      }
    } else if (a.type === "wait") await sh("sleep 2");
    else if (a.type !== "screenshot") throw new Error(`unknown action ${a.type}`);
  };

  // The whole conversation goes back to the model each turn.
  const input: any[] = [{ role: "user", content: task }];
  for (let turn = 0; turn < 30; turn++) {
    const response = await openai.responses.create({ model: "gpt-6.2-sol", tools: [{ type: "computer" }], input });
    input.push(...response.output);
    const call: any = response.output.find((item) => item.type === "computer_call");
    if (!call) {
      console.log(`Model: ${response.output_text}`);
      break;
    }
    if (call.pending_safety_checks?.length) throw new Error(`the model asks for a human check: ${JSON.stringify(call.pending_safety_checks)}`);
    // A call holds a batch of actions in order; older models send a single `action`.
    for (const action of call.actions ?? [call.action]) {
      console.log(`Model: ${JSON.stringify(action)}`);
      await act(action);
    }
    const image = (await screenshot()).toString("base64");
    input.push({
      type: "computer_call_output",
      call_id: call.call_id,
      output: { type: "computer_screenshot", image_url: `data:image/png;base64,${image}`, detail: "original" },
    });
  }

  // Check the file on disk, not the model's own report.
  const lines = (await sbx.files.read("/home/user/Desktop/groceries.txt")).split("\n").filter(Boolean);
  console.log(`groceries.txt: ${lines.join(", ")}`);
  writeFileSync("desktop.png", await screenshot());
  console.log("Saved desktop.png");
} finally {
  await sbx.kill();
}
