# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import json
import sys
from pathlib import Path

import anthropic
from blinkvm import Sandbox

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from desktop import open_form_desktop  # noqa: E402  (../desktop.py, shared with the OpenAI variant)

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan."
expected = {"name": "Ada Lovelace", "email": "ada@example.com", "plan": "Team"}

# An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    # Starts the sign-up form in Chrome; ../desktop.py runs each action with xdotool and takes screenshots.
    desktop = open_form_desktop(sbx)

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
        # Run the turn's actions in order. Each gets one result, echoing toolset_name; after a failure the rest are skipped.
        results, failed = [], False
        for call in calls:
            result = {"type": "tool_result", "tool_use_id": call.id, "toolset_name": "computer"}
            if failed:
                results.append({**result, "content": "Not executed: an earlier computer action in this turn failed.", "is_error": True})
                continue
            print(f"Claude: {call.name} {json.dumps(call.input, separators=(',', ':'))}")
            try:
                results.append({**result, "content": desktop.claude(call.name, call.input)})
            except Exception as e:
                failed = True
                results.append({**result, "content": f"Error: {e}", "is_error": True})
        messages.append({"role": "user", "content": results})

    # Check what the form's server saved, not what Claude says it did.
    saved = desktop.submission()
    print(desktop.save_screenshots())
    for field, want in expected.items():
        if saved.get(field) != want:
            raise SystemExit(f"The form saved {field}={saved.get(field)!r}, expected {want!r}")
    print(f"Form saved: name={saved['name']}, email={saved['email']}, plan={saved['plan']} (all three match)")
