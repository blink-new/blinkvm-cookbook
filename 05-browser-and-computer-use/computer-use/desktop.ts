// The desktop side of the computer-use recipe: it starts the sign-up form in Chrome, runs a model's actions with
// xdotool, takes screenshots with scrot and reads back what the form saved. Coordinates are screen pixels, as the
// screenshots are. Used by both TypeScript variants.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { Sandbox } from "@blinkdotnew/blinkvm";

const CLAUDE_CLICKS: Record<string, string> = {
  left_click: "click 1",
  right_click: "click 3",
  middle_click: "click 2",
  double_click: "click --repeat 2 1",
  triple_click: "click --repeat 3 1",
};
const OPENAI_BUTTONS: Record<string, number> = { left: 1, wheel: 2, right: 3, back: 8, forward: 9 };
// OpenAI names keys like a keyboard (CTRL, ENTER); xdotool wants X key names.
const KEYS: Record<string, string> = {
  ENTER: "Return", ESC: "Escape", SPACE: "space", BACKSPACE: "BackSpace", TAB: "Tab", DELETE: "Delete",
  CTRL: "ctrl", SHIFT: "shift", ALT: "alt", OPTION: "alt", META: "super", CMD: "super",
  ARROWUP: "Up", ARROWDOWN: "Down", ARROWLEFT: "Left", ARROWRIGHT: "Right", PAGEUP: "Page_Up", PAGEDOWN: "Page_Down",
};
const xKey = (k: string) => KEYS[k.toUpperCase()] ?? (k.length === 1 ? k.toLowerCase() : k);
const xy = (x: number, y: number) => `${Math.round(Number(x))} ${Math.round(Number(y))}`;

export async function openFormDesktop(sbx: Sandbox) {
  const sh = (cmd: string, envs: Record<string, string> = {}) =>
    sbx.commands.run(cmd, { envs: { DISPLAY: ":0", ...envs }, timeoutMs: 60_000 });
  const start = (cmd: string) => sbx.commands.run(cmd, { background: true, envs: { DISPLAY: ":0" } });
  await start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp");
  await sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done");
  await start("startxfce4");
  await sbx.files.write("/home/user/form_app.py", readFileSync(new URL("form_app.py", import.meta.url)));
  await start("python3 /home/user/form_app.py");
  await sh("until pgrep -x xfdesktop > /dev/null && curl -sf localhost:8000 > /dev/null; do sleep 0.2; done");
  await start("google-chrome --kiosk --no-first-run --disable-gpu --password-store=basic http://localhost:8000/");
  await sh("until xdotool search --onlyvisible --name 'Sign up' > /dev/null; do sleep 0.2; done");
  console.log("Chrome shows a sign-up form on a 1024x768 desktop");

  // Every screen the model sees is also kept, with the mouse pointer drawn in, in a new folder for this run.
  // The random suffix keeps two runs that start in the same second apart.
  mkdirSync("screenshots", { recursive: true });
  const shotDir = mkdtempSync(`screenshots/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}-`);
  let shots = 0;
  const screenshot = async () => {
    await sh("scrot --pointer -o /tmp/screen.png");
    const png = Buffer.from(await sbx.files.read("/tmp/screen.png", { format: "bytes" }));
    writeFileSync(`${shotDir}/${String(++shots).padStart(2, "0")}.png`, png);
    return png;
  };
  // xdotool types "\n" as a key most apps ignore, so press Return between lines.
  const type = async (text: string) => {
    for (const [i, line] of String(text).split("\n").entries()) {
      if (i > 0) await sh("xdotool key Return");
      if (line) await sh('xdotool type --delay 20 -- "$LINE"', { LINE: line });
    }
  };

  return {
    screenshot,
    /** Takes a last screenshot and says how many this run kept, and where. */
    async saveScreenshots() {
      await screenshot();
      return `Saved ${shots} screenshots in ${shotDir}/`;
    },

    /** One member of Claude's computer toolset. A screenshot comes back as an image block, the rest as text. */
    async claude(name: string, input: any) {
      const at = input.coordinate ? `mousemove ${xy(input.coordinate[0], input.coordinate[1])} ` : "";
      const held = (cmd: string) => (input.text ? `keydown "$TEXT" ${cmd} keyup "$TEXT"` : cmd);
      const xdo = (args: string) => sh(`xdotool ${args}`, { TEXT: String(input.text ?? "") });
      if (name === "screenshot") {
        const data = (await screenshot()).toString("base64");
        return [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/png" as const, data } }];
      } else if (CLAUDE_CLICKS[name]) await xdo(at + held(CLAUDE_CLICKS[name]));
      else if (name === "mouse_move") await xdo(at);
      else if (name === "left_click_drag") {
        const [x, y] = input.start_coordinate;
        await xdo(`mousemove ${xy(x, y)} ${held(`mousedown 1 mousemove ${xy(input.coordinate[0], input.coordinate[1])} mouseup 1`)}`);
      } else if (name === "left_mouse_down" || name === "left_mouse_up") await xdo(name === "left_mouse_down" ? "mousedown 1" : "mouseup 1");
      else if (name === "type") await type(input.text);
      else if (name === "key") await xdo(`key --repeat ${Math.round(input.repeat ?? 1)} -- "$TEXT"`);
      else if (name === "hold_key") await xdo(`keydown "$TEXT" sleep ${Number(input.duration)} keyup "$TEXT"`);
      else if (name === "scroll") {
        const button = { up: 4, down: 5, left: 6, right: 7 }[input.scroll_direction as string];
        await xdo(at + held(`click --repeat ${Math.round(input.scroll_amount ?? 1)} ${button}`));
      } else if (name === "wait") await sh(`sleep ${Number(input.duration)}`);
      else if (name === "cursor_position") {
        const { stdout } = await xdo("getmouselocation --shell");
        return stdout.split("\n").filter((l) => /^[XY]=/.test(l)).join(", ");
      } else throw new Error(`${name} is not available on this desktop`);
      return "OK";
    },

    /** One action from an OpenAI computer_call. */
    async openai(a: any) {
      if (a.keys?.length && a.type !== "keypress") throw new Error(`held keys on ${a.type} are not supported`);
      if (a.type === "click") await sh(`xdotool mousemove ${xy(a.x, a.y)} click ${OPENAI_BUTTONS[a.button] ?? 1}`);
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
      else if (a.type === "type") await type(a.text);
      else if (a.type === "wait") await sh("sleep 2");
      else if (a.type !== "screenshot") throw new Error(`unknown action ${a.type}`);
    },

    /** What the form's server saved when the browser posted it. */
    async submission(): Promise<Record<string, string>> {
      await sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done");
      if (!(await sbx.files.exists("/home/user/submission.json"))) throw new Error("The form was not sent");
      return JSON.parse(await sbx.files.read("/home/user/submission.json"));
    },
  };
}
