# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai==3.73.0"]
# ///
import base64
import json
import sys
from pathlib import Path

from blinkvm import Sandbox
from openai import OpenAI

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from desktop import open_form_desktop  # noqa: E402  (../desktop.py, shared with the Claude variant)

client = OpenAI()  # reads OPENAI_API_KEY
task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan."
expected = {"name": "Ada Lovelace", "email": "ada@example.com", "plan": "Team"}

# An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    # Starts the sign-up form in Chrome; ../desktop.py runs each action with xdotool and takes screenshots.
    desktop = open_form_desktop(sbx)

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
            desktop.openai(action)
        image = base64.b64encode(desktop.screenshot()).decode()
        conversation.append({
            "type": "computer_call_output",
            "call_id": call["call_id"],
            "output": {"type": "computer_screenshot", "image_url": f"data:image/png;base64,{image}", "detail": "original"},
        })  # fmt: skip

    # Check what the form's server saved, not what the model says it did.
    saved = desktop.submission()
    print(desktop.save_screenshots())
    for field, want in expected.items():
        if saved.get(field) != want:
            raise SystemExit(f"The form saved {field}={saved.get(field)!r}, expected {want!r}")
    print(f"Form saved: name={saved['name']}, email={saved['email']}, plan={saved['plan']} (all three match)")
