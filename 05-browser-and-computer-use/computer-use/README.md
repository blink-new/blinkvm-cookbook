# Let Claude or an OpenAI model fill out a form on a Linux desktop

A model sees a sandbox's desktop in screenshots, clicks and types until a sign-up form in Chrome is sent, and the recipe checks what the form saved.

**Done when:** it prints `Form saved: name=Ada Lovelace, email=ada@example.com, plan=Team (all three match)` and keeps every screen the model saw in a new `screenshots/<time>/` folder.

![Screenshots from a real run, in order: the blank sign-up form in Chrome, the name and email typed in, the Team plan picked, and the thank-you page for Ada Lovelace](assets/result.gif)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | Claude · Python, Claude · TypeScript, OpenAI · Python, OpenAI · TypeScript | a BlinkVM key, an Anthropic or an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`) or your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- computer-use` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/computer-use
   ```

4. Run any variant:

   - **Claude · Python** (uv): `cd claude-python && uv run main.py`. No uv? `cd claude-python && pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`
   - **Claude · TypeScript** (Node 22.18 or later): `cd claude-typescript && npm install && node index.ts`
   - **OpenAI · Python** (uv): `cd openai-python && uv run main.py`. No uv? `cd openai-python && pip install blinkvm==1.0.6 openai==3.73.0 && python main.py`
   - **OpenAI · TypeScript** (Node 22.18 or later): `cd openai-typescript && npm install && node index.ts`

## The code

### Claude · Python: `claude-python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import base64
import json
from datetime import datetime, timezone
from pathlib import Path

import anthropic
from blinkvm import Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan."
expected = {"name": "Ada Lovelace", "email": "ada@example.com", "plan": "Team"}
CLICKS = {
    "left_click": "click 1",
    "right_click": "click 3",
    "middle_click": "click 2",
    "double_click": "click --repeat 2 1",
    "triple_click": "click --repeat 3 1",
}

# An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")

    def sh(cmd, **envs):
        return sbx.commands.run(cmd, envs={"DISPLAY": ":0", **envs}, timeout=60)

    def start(cmd):
        sbx.commands.run(cmd, background=True, envs={"DISPLAY": ":0"})

    start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp")
    sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done")
    start("startxfce4")
    sbx.files.write("/home/user/form_app.py", (Path(__file__).parent.parent / "form_app.py").read_text())
    start("python3 /home/user/form_app.py")
    sh("until pgrep -x xfdesktop > /dev/null && curl -sf localhost:8000 > /dev/null; do sleep 0.2; done")
    start("google-chrome --kiosk --no-first-run --disable-gpu --password-store=basic http://localhost:8000/")
    sh("until xdotool search --onlyvisible --name 'Sign up' > /dev/null; do sleep 0.2; done")
    print("Chrome shows a sign-up form on a 1024x768 desktop")

    # Every screen the model sees is also kept, with the mouse pointer drawn in, in a new folder for this run.
    shot_dir = Path("screenshots") / datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%S")
    shot_dir.mkdir(parents=True, exist_ok=True)
    shots = []

    def screenshot():
        sh("scrot --pointer -o /tmp/screen.png")
        png = sbx.files.read("/tmp/screen.png", format="bytes")
        shots.append(png)
        (shot_dir / f"{len(shots):02d}.png").write_bytes(png)
        return png

    def act(name, inp):
        """Runs one member of Claude's computer toolset with xdotool. Coordinates are screen pixels, as the screenshots are."""
        xy = lambda c: " ".join(str(round(float(n))) for n in c)  # noqa: E731
        at = f"mousemove {xy(inp['coordinate'])} " if inp.get("coordinate") else ""
        held = lambda cmd: f'keydown "$TEXT" {cmd} keyup "$TEXT"' if inp.get("text") else cmd  # noqa: E731
        xdo = lambda args: sh(f"xdotool {args}", TEXT=str(inp.get("text", "")))  # noqa: E731
        if name == "screenshot":
            data = base64.b64encode(screenshot()).decode()
            return [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": data}}]
        elif name in CLICKS:
            xdo(at + held(CLICKS[name]))
        elif name == "mouse_move":
            xdo(at)
        elif name == "left_click_drag":
            xdo(f"mousemove {xy(inp['start_coordinate'])} " + held(f"mousedown 1 mousemove {xy(inp['coordinate'])} mouseup 1"))
        elif name in ("left_mouse_down", "left_mouse_up"):
            xdo("mousedown 1" if name == "left_mouse_down" else "mouseup 1")
        elif name == "type":
            # xdotool types "\n" as a key most apps ignore, so press Return between lines.
            for i, line in enumerate(str(inp["text"]).split("\n")):
                if i > 0:
                    sh("xdotool key Return")
                if line:
                    sh('xdotool type --delay 20 -- "$LINE"', LINE=line)
        elif name == "key":
            xdo(f'key --repeat {round(inp.get("repeat", 1))} -- "$TEXT"')
        elif name == "hold_key":
            xdo(f'keydown "$TEXT" sleep {float(inp["duration"])} keyup "$TEXT"')
        elif name == "scroll":
            button = {"up": 4, "down": 5, "left": 6, "right": 7}[inp["scroll_direction"]]
            xdo(at + held(f"click --repeat {round(inp.get('scroll_amount', 1))} {button}"))
        elif name == "wait":
            sh(f"sleep {float(inp['duration'])}")
        elif name == "cursor_position":
            out = xdo("getmouselocation --shell").stdout
            return ", ".join(line for line in out.splitlines() if line[:2] in ("X=", "Y="))
        else:
            raise ValueError(f"{name} is not available on this desktop")
        return "OK"

    messages = [{"role": "user", "content": task}]
    for _ in range(30):
        reply = client.messages.create(
            model="claude-opus-5-5",
            max_tokens=16000,
            # Zoom needs image cropping this executor does not do, so it is turned off.
            tools=[{"type": "computer_toolset_20260801", "configs": {"zoom": {"enabled": False}}}],
            messages=messages,
        )
        messages.append({"role": "assistant", "content": reply.content})
        calls = [b for b in reply.content if b.type == "tool_use"]
        if not calls:
            for b in reply.content:
                if b.type == "text":
                    print(f"Claude: {b.text}")
            break
        # Several actions can come in one turn: run them in order and stop at the first failure.
        results, failed = [], False
        for call in calls:
            result = {"type": "tool_result", "tool_use_id": call.id, "toolset_name": "computer"}
            if failed:
                results.append({**result, "content": "Not executed: an earlier computer action in this turn failed.", "is_error": True})
                continue
            print(f"Claude: {call.name} {json.dumps(call.input, separators=(',', ':'))}")
            try:
                results.append({**result, "content": act(call.name, call.input)})
            except Exception as e:
                failed = True
                results.append({**result, "content": f"Error: {e}", "is_error": True})
        messages.append({"role": "user", "content": results})

    # The form's server wrote what the browser posted; check it.
    sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done")
    if not sbx.files.exists("/home/user/submission.json"):
        raise SystemExit("The form was not sent")
    saved = json.loads(sbx.files.read("/home/user/submission.json"))
    screenshot()
    print(f"Saved {len(shots)} screenshots in {shot_dir}/")
    for field, want in expected.items():
        if saved.get(field) != want:
            raise SystemExit(f"The form saved {field}={saved.get(field)!r}, expected {want!r}")
    print(f"Form saved: name={saved['name']}, email={saved['email']}, plan={saved['plan']} (all three match)")
```

<details>
<summary><b>Claude · TypeScript</b>: <code>claude-typescript/index.ts</code></summary>

```ts
import Anthropic from "@anthropic-ai/sdk";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan.";
const expected: Record<string, string> = { name: "Ada Lovelace", email: "ada@example.com", plan: "Team" };
const CLICKS: Record<string, string> = {
  left_click: "click 1",
  right_click: "click 3",
  middle_click: "click 2",
  double_click: "click --repeat 2 1",
  triple_click: "click --repeat 3 1",
};

// An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const sh = (cmd: string, envs: Record<string, string> = {}) =>
    sbx.commands.run(cmd, { envs: { DISPLAY: ":0", ...envs }, timeoutMs: 60_000 });
  const start = (cmd: string) => sbx.commands.run(cmd, { background: true, envs: { DISPLAY: ":0" } });
  await start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp");
  await sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done");
  await start("startxfce4");
  await sbx.files.write("/home/user/form_app.py", readFileSync(new URL("../form_app.py", import.meta.url)));
  await start("python3 /home/user/form_app.py");
  await sh("until pgrep -x xfdesktop > /dev/null && curl -sf localhost:8000 > /dev/null; do sleep 0.2; done");
  await start("google-chrome --kiosk --no-first-run --disable-gpu --password-store=basic http://localhost:8000/");
  await sh("until xdotool search --onlyvisible --name 'Sign up' > /dev/null; do sleep 0.2; done");
  console.log("Chrome shows a sign-up form on a 1024x768 desktop");

  // Every screen the model sees is also kept, with the mouse pointer drawn in, in a new folder for this run.
  const shotDir = `screenshots/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}`;
  mkdirSync(shotDir, { recursive: true });
  let shots = 0;
  const screenshot = async () => {
    await sh("scrot --pointer -o /tmp/screen.png");
    const png = Buffer.from(await sbx.files.read("/tmp/screen.png", { format: "bytes" }));
    writeFileSync(`${shotDir}/${String(++shots).padStart(2, "0")}.png`, png);
    return png;
  };
  // Runs one member of Claude's computer toolset with xdotool. Coordinates are screen pixels, as the screenshots are.
  const act = async (name: string, input: any): Promise<string | Anthropic.ImageBlockParam[]> => {
    const xy = (c: number[]) => c.map((n) => Math.round(Number(n))).join(" ");
    const at = input.coordinate ? `mousemove ${xy(input.coordinate)} ` : "";
    const held = (cmd: string) => (input.text ? `keydown "$TEXT" ${cmd} keyup "$TEXT"` : cmd);
    const xdo = (args: string) => sh(`xdotool ${args}`, { TEXT: String(input.text ?? "") });
    if (name === "screenshot") {
      const data = (await screenshot()).toString("base64");
      return [{ type: "image", source: { type: "base64", media_type: "image/png", data } }];
    } else if (CLICKS[name]) await xdo(at + held(CLICKS[name]));
    else if (name === "mouse_move") await xdo(at);
    else if (name === "left_click_drag")
      await xdo(`mousemove ${xy(input.start_coordinate)} ${held(`mousedown 1 mousemove ${xy(input.coordinate)} mouseup 1`)}`);
    else if (name === "left_mouse_down" || name === "left_mouse_up") await xdo(name === "left_mouse_down" ? "mousedown 1" : "mouseup 1");
    else if (name === "type") {
      // xdotool types "\n" as a key most apps ignore, so press Return between lines.
      for (const [i, line] of String(input.text).split("\n").entries()) {
        if (i > 0) await sh("xdotool key Return");
        if (line) await sh('xdotool type --delay 20 -- "$LINE"', { LINE: line });
      }
    }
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
  };

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: task }];
  for (let turn = 0; turn < 30; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      // Zoom needs image cropping this executor does not do, so it is turned off.
      tools: [{ type: "computer_toolset_20260801", configs: { zoom: { enabled: false } } }],
      messages,
    });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b) => b.type === "tool_use");
    if (calls.length === 0) {
      for (const b of reply.content) if (b.type === "text") console.log(`Claude: ${b.text}`);
      break;
    }
    // Several actions can come in one turn: run them in order and stop at the first failure.
    const results: Anthropic.ToolResultBlockParam[] = [];
    let failed = false;
    for (const call of calls) {
      const result = { type: "tool_result" as const, tool_use_id: call.id, toolset_name: "computer" };
      if (failed) {
        results.push({ ...result, content: "Not executed: an earlier computer action in this turn failed.", is_error: true });
        continue;
      }
      console.log(`Claude: ${call.name} ${JSON.stringify(call.input)}`);
      try {
        results.push({ ...result, content: await act(call.name, call.input) });
      } catch (e) {
        failed = true;
        results.push({ ...result, content: `Error: ${(e as Error).message}`, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }

  // The form's server wrote what the browser posted; check it.
  await sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done");
  if (!(await sbx.files.exists("/home/user/submission.json"))) throw new Error("The form was not sent");
  const saved = JSON.parse(await sbx.files.read("/home/user/submission.json"));
  await screenshot();
  console.log(`Saved ${shots} screenshots in ${shotDir}/`);
  for (const [field, want] of Object.entries(expected)) {
    if (saved[field] !== want) throw new Error(`The form saved ${field}=${JSON.stringify(saved[field])}, expected ${JSON.stringify(want)}`);
  }
  console.log(`Form saved: name=${saved.name}, email=${saved.email}, plan=${saved.plan} (all three match)`);
} finally {
  await sbx.kill();
}
```

</details>

<details>
<summary><b>OpenAI · Python</b>: <code>openai-python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai==3.73.0"]
# ///
import base64
import json
from datetime import datetime, timezone
from pathlib import Path

from blinkvm import Sandbox
from openai import OpenAI

client = OpenAI()  # reads OPENAI_API_KEY
task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan."
expected = {"name": "Ada Lovelace", "email": "ada@example.com", "plan": "Team"}
BUTTONS = {"left": 1, "wheel": 2, "right": 3, "back": 8, "forward": 9}
# The model names keys like a keyboard (CTRL, ENTER); xdotool wants X key names.
KEYS = {
    "ENTER": "Return", "ESC": "Escape", "SPACE": "space", "BACKSPACE": "BackSpace", "TAB": "Tab", "DELETE": "Delete",
    "CTRL": "ctrl", "SHIFT": "shift", "ALT": "alt", "OPTION": "alt", "META": "super", "CMD": "super",
    "ARROWUP": "Up", "ARROWDOWN": "Down", "ARROWLEFT": "Left", "ARROWRIGHT": "Right", "PAGEUP": "Page_Up", "PAGEDOWN": "Page_Down",
}  # fmt: skip


def x_key(k):
    return KEYS.get(k.upper(), k.lower() if len(k) == 1 else k)


# An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")

    def sh(cmd, **envs):
        return sbx.commands.run(cmd, envs={"DISPLAY": ":0", **envs}, timeout=60)

    def start(cmd):
        sbx.commands.run(cmd, background=True, envs={"DISPLAY": ":0"})

    start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp")
    sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done")
    start("startxfce4")
    sbx.files.write("/home/user/form_app.py", (Path(__file__).parent.parent / "form_app.py").read_text())
    start("python3 /home/user/form_app.py")
    sh("until pgrep -x xfdesktop > /dev/null && curl -sf localhost:8000 > /dev/null; do sleep 0.2; done")
    start("google-chrome --kiosk --no-first-run --disable-gpu --password-store=basic http://localhost:8000/")
    sh("until xdotool search --onlyvisible --name 'Sign up' > /dev/null; do sleep 0.2; done")
    print("Chrome shows a sign-up form on a 1024x768 desktop")

    # Every screen the model sees is also kept, with the mouse pointer drawn in, in a new folder for this run.
    shot_dir = Path("screenshots") / datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%S")
    shot_dir.mkdir(parents=True, exist_ok=True)
    shots = []

    def screenshot():
        sh("scrot --pointer -o /tmp/screen.png")
        png = sbx.files.read("/tmp/screen.png", format="bytes")
        shots.append(png)
        (shot_dir / f"{len(shots):02d}.png").write_bytes(png)
        return png

    def act(a):
        """Runs one computer action with xdotool. Coordinates are screen pixels, as the screenshots are."""
        if a.get("keys") and a["type"] != "keypress":
            raise ValueError(f"held keys on {a['type']} are not supported")
        xy = lambda x, y: f"{round(x)} {round(y)}"  # noqa: E731
        if a["type"] == "click":
            sh(f"xdotool mousemove {xy(a['x'], a['y'])} click {BUTTONS.get(a.get('button'), 1)}")
        elif a["type"] == "double_click":
            sh(f"xdotool mousemove {xy(a['x'], a['y'])} click --repeat 2 1")
        elif a["type"] == "move":
            sh(f"xdotool mousemove {xy(a['x'], a['y'])}")
        elif a["type"] == "drag":
            first, *rest = a["path"]
            moves = " ".join(f"mousemove {xy(p['x'], p['y'])}" for p in rest)
            sh(f"xdotool mousemove {xy(first['x'], first['y'])} mousedown 1 {moves} mouseup 1")
        elif a["type"] == "scroll":
            dy, dx = round(a["scroll_y"] / 100), round(a["scroll_x"] / 100)
            if dy:
                sh(f"xdotool mousemove {xy(a['x'], a['y'])} click --repeat {abs(dy)} {5 if dy > 0 else 4}")
            if dx:
                sh(f"xdotool mousemove {xy(a['x'], a['y'])} click --repeat {abs(dx)} {7 if dx > 0 else 6}")
        elif a["type"] == "keypress":
            sh('xdotool key -- "$KEYS"', KEYS="+".join(x_key(k) for k in a["keys"]))
        elif a["type"] == "type":
            # xdotool types "\n" as a key most apps ignore, so press Return between lines.
            for i, line in enumerate(str(a["text"]).split("\n")):
                if i > 0:
                    sh("xdotool key Return")
                if line:
                    sh('xdotool type --delay 20 -- "$LINE"', LINE=line)
        elif a["type"] == "wait":
            sh("sleep 2")
        elif a["type"] != "screenshot":
            raise ValueError(f"unknown action {a['type']}")

    # The whole conversation goes back to the model each turn.
    conversation = [{"role": "user", "content": task}]
    for _ in range(30):
        response = client.responses.create(model="gpt-6.2-sol", tools=[{"type": "computer"}], input=conversation)
        output = [item.to_dict() for item in response.output]
        conversation += output
        call = next((item for item in output if item["type"] == "computer_call"), None)
        if call is None:
            print(f"Model: {response.output_text}")
            break
        if call.get("pending_safety_checks"):
            raise SystemExit(f"The model asks for a human check: {call['pending_safety_checks']}")
        # A call holds a batch of actions in order; older models send a single `action`.
        for action in call.get("actions") or [call["action"]]:
            print(f"Model: {json.dumps(action, separators=(',', ':'))}")
            act(action)
        image = base64.b64encode(screenshot()).decode()
        conversation.append({
            "type": "computer_call_output",
            "call_id": call["call_id"],
            "output": {"type": "computer_screenshot", "image_url": f"data:image/png;base64,{image}", "detail": "original"},
        })  # fmt: skip

    # The form's server wrote what the browser posted; check it.
    sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done")
    if not sbx.files.exists("/home/user/submission.json"):
        raise SystemExit("The form was not sent")
    saved = json.loads(sbx.files.read("/home/user/submission.json"))
    screenshot()
    print(f"Saved {len(shots)} screenshots in {shot_dir}/")
    for field, want in expected.items():
        if saved.get(field) != want:
            raise SystemExit(f"The form saved {field}={saved.get(field)!r}, expected {want!r}")
    print(f"Form saved: name={saved['name']}, email={saved['email']}, plan={saved['plan']} (all three match)")
```

</details>

<details>
<summary><b>OpenAI · TypeScript</b>: <code>openai-typescript/index.ts</code></summary>

```ts
import OpenAI from "openai";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

const openai = new OpenAI(); // reads OPENAI_API_KEY
const task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan.";
const expected: Record<string, string> = { name: "Ada Lovelace", email: "ada@example.com", plan: "Team" };
const BUTTONS: Record<string, number> = { left: 1, wheel: 2, right: 3, back: 8, forward: 9 };
// The model names keys like a keyboard (CTRL, ENTER); xdotool wants X key names.
const KEYS: Record<string, string> = {
  ENTER: "Return", ESC: "Escape", SPACE: "space", BACKSPACE: "BackSpace", TAB: "Tab", DELETE: "Delete",
  CTRL: "ctrl", SHIFT: "shift", ALT: "alt", OPTION: "alt", META: "super", CMD: "super",
  ARROWUP: "Up", ARROWDOWN: "Down", ARROWLEFT: "Left", ARROWRIGHT: "Right", PAGEUP: "Page_Up", PAGEDOWN: "Page_Down",
};
const xKey = (k: string) => KEYS[k.toUpperCase()] ?? (k.length === 1 ? k.toLowerCase() : k);

// An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("desktop", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const sh = (cmd: string, envs: Record<string, string> = {}) =>
    sbx.commands.run(cmd, { envs: { DISPLAY: ":0", ...envs }, timeoutMs: 60_000 });
  const start = (cmd: string) => sbx.commands.run(cmd, { background: true, envs: { DISPLAY: ":0" } });
  await start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp");
  await sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done");
  await start("startxfce4");
  await sbx.files.write("/home/user/form_app.py", readFileSync(new URL("../form_app.py", import.meta.url)));
  await start("python3 /home/user/form_app.py");
  await sh("until pgrep -x xfdesktop > /dev/null && curl -sf localhost:8000 > /dev/null; do sleep 0.2; done");
  await start("google-chrome --kiosk --no-first-run --disable-gpu --password-store=basic http://localhost:8000/");
  await sh("until xdotool search --onlyvisible --name 'Sign up' > /dev/null; do sleep 0.2; done");
  console.log("Chrome shows a sign-up form on a 1024x768 desktop");

  // Every screen the model sees is also kept, with the mouse pointer drawn in, in a new folder for this run.
  const shotDir = `screenshots/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}`;
  mkdirSync(shotDir, { recursive: true });
  let shots = 0;
  const screenshot = async () => {
    await sh("scrot --pointer -o /tmp/screen.png");
    const png = Buffer.from(await sbx.files.read("/tmp/screen.png", { format: "bytes" }));
    writeFileSync(`${shotDir}/${String(++shots).padStart(2, "0")}.png`, png);
    return png;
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

  // The form's server wrote what the browser posted; check it.
  await sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done");
  if (!(await sbx.files.exists("/home/user/submission.json"))) throw new Error("The form was not sent");
  const saved = JSON.parse(await sbx.files.read("/home/user/submission.json"));
  await screenshot();
  console.log(`Saved ${shots} screenshots in ${shotDir}/`);
  for (const [field, want] of Object.entries(expected)) {
    if (saved[field] !== want) throw new Error(`The form saved ${field}=${JSON.stringify(saved[field])}, expected ${JSON.stringify(want)}`);
  }
  console.log(`Form saved: name=${saved.name}, email=${saved.email}, plan=${saved.plan} (all three match)`);
} finally {
  await sbx.kill();
}
```

</details>

Also in this recipe: [`form_app.py`](form_app.py).

## What you'll see

```text
Sandbox h-ccedbe231a4c-6910a9487d0c75d1 is ready
Chrome shows a sign-up form on a 1024x768 desktop
Claude: screenshot {}
Claude: left_click {"coordinate":[520,201]}
Claude: type {"text":"Ada Lovelace"}
Claude: left_click {"coordinate":[520,303]}
Claude: type {"text":"ada@example.com"}
Claude: left_click {"coordinate":[712,407]}
Claude: screenshot {}
Claude: left_click {"coordinate":[520,493]}
Claude: screenshot {}
Claude: I signed Ada Lovelace up for the Team plan with ada@example.com, and the page now says "Thanks, Ada Lovelace!"
Saved 4 screenshots in screenshots/2026-12-18T10-07-48/
Form saved: name=Ada Lovelace, email=ada@example.com, plan=Team (all three match)
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- `Sandbox.create("desktop")` starts a microVM with Xfce, Chrome and xdotool; `commands.run(..., { background: true })` starts the screen, the session, a small form server ([`form_app.py`](form_app.py)) and Chrome showing the form.
- Claude gets the `computer_toolset_20260801` tool: each `tool_use` block names one action (`screenshot`, `left_click`, `type`, `key`, ...), and every `tool_result` echoes `toolset_name: "computer"`. An OpenAI model gets the Responses API's `computer` tool: each `computer_call` holds a batch of `actions`, answered with a `computer_call_output` screenshot.
- Every action runs with `xdotool` through `commands.run`, and screenshots come from `scrot` through `files.read`. When the model stops asking for actions, the recipe reads the `submission.json` the form server wrote and checks each field against the expected values, failing on the first one that differs, so the check does not rely on the model's own report.

## Next steps

- [Watch and control a sandbox desktop from your browser](../live-desktop/)
- [Claude's computer use tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
- [OpenAI's computer use guide](https://developers.openai.com/api/docs/guides/tools-computer-use)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let Claude or an OpenAI model fill out a form on a Linux desktop" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/05-browser-and-computer-use/computer-use/claude-python
3. uv run main.py
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- computer-use
4. Done when: it prints `Form saved: name=Ada Lovelace, email=ada@example.com, plan=Team (all three match)` and keeps every screen the model saw in a new `screenshots/<time>/` folder.
Then explain how claude-python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
