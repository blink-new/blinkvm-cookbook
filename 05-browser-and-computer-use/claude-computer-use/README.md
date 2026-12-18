# Let Claude fill out a form on a Linux desktop

Claude sees a sandbox's desktop in screenshots and clicks and types through its computer use tools until a sign-up form in Chrome is filled in and sent.

**Done when:** it prints `submission.json: name=Ada Lovelace, email=ada@example.com, plan=Team` and saves `desktop.png`.

![The sandbox desktop after Claude sent the form: Chrome shows "Thanks, Ada Lovelace!" and the Team plan](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | Python, TypeScript | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key: `export ANTHROPIC_API_KEY=...`. No key? From the cookbook root, `npm run recipe -- claude-computer-use` runs this recipe with the same fixed model reply CI uses.

3. Run it:

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/claude-computer-use/python
   uv run main.py
   ```

   No uv? `pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/claude-computer-use/typescript
   npm install && node index.ts
   ```

## The code

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import base64
import json
from pathlib import Path

import anthropic
from blinkvm import Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan."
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

    def screenshot():
        sh("scrot -o /tmp/screen.png")
        return sbx.files.read("/tmp/screen.png", format="bytes")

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
    print(f"submission.json: name={saved['name']}, email={saved['email']}, plan={saved['plan']}")
    Path("desktop.png").write_bytes(screenshot())
    print("Saved desktop.png")
```

Also in `python/`: [`../form_app.py`](python/../form_app.py).

### TypeScript: `typescript/index.ts`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan.";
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

  const screenshot = async () => {
    await sh("scrot -o /tmp/screen.png");
    return Buffer.from(await sbx.files.read("/tmp/screen.png", { format: "bytes" }));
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
  console.log(`submission.json: name=${saved.name}, email=${saved.email}, plan=${saved.plan}`);
  writeFileSync("desktop.png", await screenshot());
  console.log("Saved desktop.png");
} finally {
  await sbx.kill();
}
```

Also in `typescript/`: [`../form_app.py`](typescript/../form_app.py).

## What you'll see

```text
Sandbox h-a89d9e2ff1d1-4e7f461cbb626106 is ready
Chrome shows a sign-up form on a 1024x768 desktop
Claude: screenshot {}
Claude: left_click {"coordinate":[520,201]}
Claude: type {"text":"Ada Lovelace"}
Claude: left_click {"coordinate":[520,303]}
Claude: type {"text":"ada@example.com"}
Claude: left_click {"coordinate":[712,407]}
Claude: left_click {"coordinate":[520,493]}
Claude: screenshot {}
Claude: I signed Ada Lovelace up for the Team plan with ada@example.com, and the page now says "Thanks, Ada Lovelace!"
submission.json: name=Ada Lovelace, email=ada@example.com, plan=Team
Saved desktop.png
```

In CI, Claude is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key. Everything that happens in the sandbox runs for real. With your own key, Claude writes the code, so its words and code will differ.

## How it works

- `Sandbox.create("desktop")` starts a microVM with Xfce, Chrome and xdotool; `commands.run(..., { background: true })` starts the screen, the session, a small form server ([`form_app.py`](form_app.py)) and Chrome showing the form.
- The `computer_toolset_20260801` tool lets Claude see and use a computer. Each `tool_use` block names one action (`screenshot`, `left_click`, `type`, `key`, ...), and the recipe runs it with `xdotool` through `commands.run`; a screenshot comes back from `scrot` through `files.read` as an image block.
- Every `tool_result` echoes `toolset_name: "computer"`. The loop ends when Claude answers in text, and the recipe then reads the `submission.json` the form server wrote, so the check does not rely on Claude's own report.

## Next steps

- [Watch and control a sandbox desktop from your browser](../live-desktop/)
- [Let an OpenAI computer-use model operate a Linux desktop](../openai-computer-use/)
- [Claude's computer use tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let Claude fill out a form on a Linux desktop" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/05-browser-and-computer-use/claude-computer-use/python
3. uv run main.py
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- claude-computer-use
4. Done when: it prints `submission.json: name=Ada Lovelace, email=ada@example.com, plan=Team` and saves `desktop.png`.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
