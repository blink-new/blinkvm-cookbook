# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai==3.73.0"]
# ///
import base64
import json
import tempfile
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
