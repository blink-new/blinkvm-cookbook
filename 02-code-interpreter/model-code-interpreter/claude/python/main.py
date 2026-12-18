# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import base64
import struct

import anthropic
from blinkvm import Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
tools = [
    {
        "name": "run_python",
        "description": "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. "
        "matplotlib is installed: call plt.show() and the user gets the chart.",
        "input_schema": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
        },
    }
]
question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth."

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    messages = [{"role": "user", "content": question}]
    answered = charted = False
    for _ in range(10):
        reply = client.messages.create(model="claude-opus-5-5", max_tokens=4096, tools=tools, messages=messages)
        messages.append({"role": "assistant", "content": reply.content})
        calls = [b for b in reply.content if b.type == "tool_use"]
        if not calls:
            text = "\n".join(b.text for b in reply.content if b.type == "text").strip()
            if text:
                print(f"Claude: {text}")
            answered = bool(text)
            break
        results = []
        for call in calls:
            code = call.input["code"]
            print(f"Claude runs:\n{code}")
            run = sbx.run_code(code, timeout=30)
            if run.error:
                output = f"{run.error.name}: {run.error.value}"
            else:
                output = ("".join(run.logs.stdout) + (run.text or "")).strip()
            print(f"Sandbox prints: {output}")
            # A chart comes back as a base64 PNG result; save it to chart.png and tell Claude it was saved there.
            for r in run.results:
                if not r.png:
                    continue
                png = base64.b64decode(r.png)
                with open("chart.png", "wb") as f:
                    f.write(png)
                width, height = struct.unpack(">II", png[16:24])
                print(f"Saved the chart to chart.png ({width}x{height} pixels)")
                output += "\n[The chart was saved as chart.png for the user.]"
                charted = True
            results.append(
                {"type": "tool_result", "tool_use_id": call.id, "content": output, "is_error": bool(run.error)}
            )
        messages.append({"role": "user", "content": results})
    # The recipe promises an answer and a chart: fail loudly if either is missing.
    if not answered:
        raise SystemExit("Claude did not give a non-empty final answer within 10 turns")
    if not charted:
        raise SystemExit("no chart came back, so chart.png was not written")
