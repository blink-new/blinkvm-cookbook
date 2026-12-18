# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import base64
import json
import tempfile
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
    # The random suffix keeps two runs that start in the same second apart.
    Path("screenshots").mkdir(exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H-%M-%S")
    shot_dir = Path("screenshots") / Path(tempfile.mkdtemp(prefix=f"{stamp}-", dir="screenshots")).name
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
