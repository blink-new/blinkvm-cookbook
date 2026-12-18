"""The desktop side of the computer-use recipe: it starts the sign-up form in Chrome, runs a model's actions with
xdotool, takes screenshots with scrot and reads back what the form saved. Coordinates are screen pixels, as the
screenshots are. Used by both Python variants."""

import base64
import json
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

CLAUDE_CLICKS = {
    "left_click": "click 1",
    "right_click": "click 3",
    "middle_click": "click 2",
    "double_click": "click --repeat 2 1",
    "triple_click": "click --repeat 3 1",
}
OPENAI_BUTTONS = {"left": 1, "wheel": 2, "right": 3, "back": 8, "forward": 9}
# OpenAI names keys like a keyboard (CTRL, ENTER); xdotool wants X key names.
KEYS = {
    "ENTER": "Return", "ESC": "Escape", "SPACE": "space", "BACKSPACE": "BackSpace", "TAB": "Tab", "DELETE": "Delete",
    "CTRL": "ctrl", "SHIFT": "shift", "ALT": "alt", "OPTION": "alt", "META": "super", "CMD": "super",
    "ARROWUP": "Up", "ARROWDOWN": "Down", "ARROWLEFT": "Left", "ARROWRIGHT": "Right", "PAGEUP": "Page_Up", "PAGEDOWN": "Page_Down",
}  # fmt: skip


def x_key(k):
    return KEYS.get(k.upper(), k.lower() if len(k) == 1 else k)


def xy(x, y):
    return f"{round(float(x))} {round(float(y))}"


def open_form_desktop(sbx):
    def sh(cmd, **envs):
        return sbx.commands.run(cmd, envs={"DISPLAY": ":0", **envs}, timeout=60)

    def start(cmd):
        sbx.commands.run(cmd, background=True, envs={"DISPLAY": ":0"})

    start("Xvfb :0 -screen 0 1024x768x24 -nolisten tcp")
    sh("until xdpyinfo > /dev/null 2>&1; do sleep 0.2; done")
    start("startxfce4")
    sbx.files.write("/home/user/form_app.py", (Path(__file__).parent / "form_app.py").read_text())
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

    def save_screenshots():
        """Takes a last screenshot and says how many this run kept, and where."""
        screenshot()
        return f"Saved {len(shots)} screenshots in {shot_dir}/"

    def type_text(text):
        # xdotool types "\n" as a key most apps ignore, so press Return between lines.
        for i, line in enumerate(str(text).split("\n")):
            if i > 0:
                sh("xdotool key Return")
            if line:
                sh('xdotool type --delay 20 -- "$LINE"', LINE=line)

    def claude(name, inp):
        """One member of Claude's computer toolset. A screenshot comes back as an image block, the rest as text."""
        at = f"mousemove {xy(*inp['coordinate'])} " if inp.get("coordinate") else ""
        held = lambda cmd: f'keydown "$TEXT" {cmd} keyup "$TEXT"' if inp.get("text") else cmd  # noqa: E731
        xdo = lambda args: sh(f"xdotool {args}", TEXT=str(inp.get("text", "")))  # noqa: E731
        if name == "screenshot":
            data = base64.b64encode(screenshot()).decode()
            return [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": data}}]
        elif name in CLAUDE_CLICKS:
            xdo(at + held(CLAUDE_CLICKS[name]))
        elif name == "mouse_move":
            xdo(at)
        elif name == "left_click_drag":
            xdo(f"mousemove {xy(*inp['start_coordinate'])} " + held(f"mousedown 1 mousemove {xy(*inp['coordinate'])} mouseup 1"))
        elif name in ("left_mouse_down", "left_mouse_up"):
            xdo("mousedown 1" if name == "left_mouse_down" else "mouseup 1")
        elif name == "type":
            type_text(inp["text"])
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

    def openai(a):
        """One action from an OpenAI computer_call."""
        if a.get("keys") and a["type"] != "keypress":
            raise ValueError(f"held keys on {a['type']} are not supported")
        if a["type"] == "click":
            sh(f"xdotool mousemove {xy(a['x'], a['y'])} click {OPENAI_BUTTONS.get(a.get('button'), 1)}")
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
            type_text(a["text"])
        elif a["type"] == "wait":
            sh("sleep 2")
        elif a["type"] != "screenshot":
            raise ValueError(f"unknown action {a['type']}")

    def submission():
        """What the form's server saved when the browser posted it."""
        sh("for i in $(seq 50); do test -f /home/user/submission.json && break; sleep 0.2; done")
        if not sbx.files.exists("/home/user/submission.json"):
            raise SystemExit("The form was not sent")
        return json.loads(sbx.files.read("/home/user/submission.json"))

    return SimpleNamespace(
        screenshot=screenshot, save_screenshots=save_screenshots, claude=claude, openai=openai, submission=submission
    )
