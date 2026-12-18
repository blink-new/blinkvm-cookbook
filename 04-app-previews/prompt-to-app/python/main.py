# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import sys
import time
from urllib.parse import urlsplit

import anthropic
from blinkvm import Sandbox, SandboxError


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
messages = [{
    "role": "user",
    "content": (
        "Build a tip calculator with an h1 of “Tip calculator”. "
        "Start with a $96 bill, a 20% tip and 3 people. "
        "Use a number input labeled “People”. "
        "Show the per-person total in a single <output> as USD with a dollar sign and two decimals. "
        "Recalculate on input. "
        "Summarize the preview test in one sentence."
    ),
}]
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

    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    try:
        page.goto(os.environ["PREVIEW_URL"])
    except Exception:
        raise RuntimeError("Preview navigation failed") from None
    print(page.get_by_role("heading", name="Tip calculator", exact=True, level=1).inner_text())
    people = page.get_by_label("People", exact=True)
    total = page.locator("output")
    expect(people).to_have_value("3")
    expect(total).to_be_visible()
    expect(total).to_have_text("$38.40")
    print("3 people:", total.inner_text())
    people.fill("4")
    expect(people).to_have_value("4")
    expect(total).to_have_text("$28.80")
    expect(total).to_be_visible()
    print("4 people:", total.inner_text())
    browser.close()
''')
        try:
            url = urlsplit(sbx.ports.preview_url(5173))
            result = browser.commands.run(
                "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=60
            )
        except Exception:
            # The command error can include the signed URL in its stderr.
            raise RuntimeError("Chromium could not verify the tip calculator") from None
        proof = result.stdout.strip()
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
