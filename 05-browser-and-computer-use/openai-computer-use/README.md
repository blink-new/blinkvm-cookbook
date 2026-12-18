# Let an OpenAI computer-use model operate a Linux desktop

An OpenAI model with the computer tool sees a sandbox's Xfce desktop in screenshots, writes a shopping list in a text editor and saves it.

**Done when:** it prints `groceries.txt: milk, eggs, bread`, read from the file the editor saved, and saves `desktop.png`.

![The sandbox's Xfce desktop after the model's actions: Mousepad shows groceries.txt saved with milk, eggs and bread on separate lines](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 6 s | under $0.001 | Python, TypeScript | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- openai-computer-use` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/openai-computer-use
   ```

4. Run any variant:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 openai==3.73.0 && python main.py`
   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai==3.73.0"]
# ///
import base64
import json
from pathlib import Path

from blinkvm import Sandbox
from openai import OpenAI

client = OpenAI()  # reads OPENAI_API_KEY
task = "In the text editor on the screen, write a shopping list with milk, eggs and bread, one per line, and save it."
BUTTONS = {"left": 1, "wheel": 2, "right": 3, "back": 8, "forward": 9}
# The model names keys like a keyboard (CTRL, ENTER); xdotool wants X key names.
KEYS = {
    "ENTER": "Return", "ESC": "Escape", "SPACE": "space", "BACKSPACE": "BackSpace", "TAB": "Tab", "DELETE": "Delete",
    "CTRL": "ctrl", "SHIFT": "shift", "ALT": "alt", "OPTION": "alt", "META": "super", "CMD": "super",
    "ARROWUP": "Up", "ARROWDOWN": "Down", "ARROWLEFT": "Left", "ARROWRIGHT": "Right", "PAGEUP": "Page_Up", "PAGEDOWN": "Page_Down",
}  # fmt: skip


def x_key(k):
    return KEYS.get(k.upper(), k.lower() if len(k) == 1 else k)


# An Xfce desktop with xdotool; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")

    def sh(cmd, **envs):
        return sbx.commands.run(cmd, envs={"DISPLAY": ":0", **envs}, timeout=60)

    def start(cmd):
        sbx.commands.run(cmd, background=True, envs={"DISPLAY": ":0"})

    start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp")
    sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done")
    start("startxfce4")
    sh("until pgrep -x xfdesktop > /dev/null; do sleep 0.2; done")
    sbx.files.write("/home/user/Desktop/groceries.txt", "")
    start("mousepad /home/user/Desktop/groceries.txt")
    sh("until xdotool search --onlyvisible --name 'groceries.txt' > /dev/null; do sleep 0.2; done")
    print("Mousepad shows an empty groceries.txt on a 1024x768 desktop")

    def screenshot():
        sh("scrot -o /tmp/screen.png")
        return sbx.files.read("/tmp/screen.png", format="bytes")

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

    # Check the file on disk, not the model's own report.
    lines = [line for line in sbx.files.read("/home/user/Desktop/groceries.txt").split("\n") if line]
    print(f"groceries.txt: {', '.join(lines)}")
    Path("desktop.png").write_bytes(screenshot())
    print("Saved desktop.png")
```

<details>
<summary><b>TypeScript</b>: <code>typescript/index.ts</code></summary>

```ts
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
```

</details>

## What you'll see

```text
Sandbox h-8640472b76d0-e5b291b3511b9389 is ready
Mousepad shows an empty groceries.txt on a 1024x768 desktop
Model: {"type":"screenshot"}
Model: {"button":"left","type":"click","x":320,"y":300}
Model: {"text":"milk\neggs\nbread\n","type":"type"}
Model: {"keys":["CTRL","S"],"type":"keypress"}
Model: I wrote milk, eggs and bread on separate lines in groceries.txt and saved it.
groceries.txt: milk, eggs, bread
Saved desktop.png
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- `Sandbox.create("desktop")` starts a microVM with Xfce, xdotool and scrot; `commands.run(..., { background: true })` starts the screen, the session and Mousepad on an empty `groceries.txt`.
- The Responses API's `computer` tool returns `computer_call` items with a batch of `actions` (`click`, `type`, `keypress`, `scroll`, ...). The recipe runs each one with `xdotool` through `commands.run` and answers with a `computer_call_output` holding a fresh `scrot` screenshot, read back with `files.read`.
- The loop ends when the model answers without a `computer_call`. The recipe then reads `groceries.txt` from the sandbox, so the check is the saved file, not the model's report.

## Next steps

- [Let Claude fill out a form on a Linux desktop](../claude-computer-use/)
- [Watch and control a sandbox desktop from your browser](../live-desktop/)
- [OpenAI's computer use guide](https://developers.openai.com/api/docs/guides/tools-computer-use)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let an OpenAI computer-use model operate a Linux desktop" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/05-browser-and-computer-use/openai-computer-use/python
3. uv run main.py
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- openai-computer-use
4. Done when: it prints `groceries.txt: milk, eggs, bread`, read from the file the editor saved, and saves `desktop.png`.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
