# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import sys
import time
from urllib.parse import urlsplit

import anthropic
from blinkvm import Sandbox, SandboxError
from check import check_preview


def start(template):
    # The first start of a template can return 503 while it warms up.
    deadline = time.monotonic() + 75
    while True:
        try:
            return Sandbox.create(template, timeout=300)
        except SandboxError as error:
            if error.status != 503 or time.monotonic() >= deadline:
                raise
            time.sleep(3)


client = anthropic.Anthropic()
model = "claude-opus-5-5"
tools = [{
    "name": "preview",
    "description": "Preview a complete src/App.tsx with a default export. Use only React and inline styles or CSS in a style tag.",
    "input_schema": {"type": "object", "properties": {"code": {"type": "string"}}, "required": ["code"]},
}]
prompt = """Build a tip calculator with an h1 of “Tip calculator”. Start at $96, 20% and 3 people.
Use a number input labeled “People”. Recalculate on input. Show the per-person total
in a single <output> with a dollar sign and two decimals. Summarize the test in one sentence."""
messages = [{"role": "user", "content": prompt}]
reply = client.messages.create(
    model=model, tools=tools, messages=messages, max_tokens=4096,
    tool_choice={"type": "tool", "name": "preview", "disable_parallel_tool_use": True},
)
call = next((b for b in reply.content if b.type == "tool_use" and b.name == "preview"), None)
if not call:
    raise RuntimeError("Expected a preview tool call")

with start("vite-react") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/app/src/App.tsx", call.input["code"])

    try:
        url = urlsplit(sbx.ports.preview_url(5173))
    except Exception:
        raise RuntimeError("Could not create the preview link") from None
    proof = check_preview(url, start)
    print("Browser read:", proof)

    messages.append({"role": "assistant", "content": reply.content})
    tool_result = {"type": "tool_result", "tool_use_id": call.id, "content": proof}
    messages.append({"role": "user", "content": [tool_result]})
    answer = client.messages.create(
        model=model, tools=tools, messages=messages, max_tokens=512, tool_choice={"type": "none"}
    )
    for block in answer.content:
        if block.type == "text":
            print("Claude:", block.text)
    print("Preview host:", url.hostname)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
