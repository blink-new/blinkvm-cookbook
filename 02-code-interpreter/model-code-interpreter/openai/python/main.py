# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai==3.73.0"]
# ///
import base64
import json
import struct

from blinkvm import Sandbox
from openai import OpenAI

client = OpenAI()  # reads OPENAI_API_KEY
tools = [
    {
        "type": "function",
        "name": "run_python",
        "description": "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. "
        "matplotlib is installed: call plt.show() and the user gets the chart.",
        "parameters": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
            "additionalProperties": False,
        },
        "strict": True,
    }
]
question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth."

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    items = [{"role": "user", "content": question}]
    answered = charted = False
    for _ in range(10):
        response = client.responses.create(model="gpt-6.3-astra", input=items, tools=tools)
        items += response.output
        calls = [item for item in response.output if item.type == "function_call"]
        if not calls:
            if response.output_text.strip():
                print(f"GPT: {response.output_text}")
            answered = bool(response.output_text.strip())
            break
        for call in calls:
            code = json.loads(call.arguments)["code"]
            print(f"GPT runs:\n{code}")
            run = sbx.run_code(code, timeout=30)
            if run.error:
                output = f"{run.error.name}: {run.error.value}"
            else:
                output = ("".join(run.logs.stdout) + (run.text or "")).strip()
            print(f"Sandbox prints: {output}")
            # A chart comes back as a base64 PNG result; save it to chart.png and tell the model it was saved there.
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
            items.append({"type": "function_call_output", "call_id": call.call_id, "output": output})
    # The recipe promises an answer and a chart: fail loudly if either is missing.
    if not answered:
        raise SystemExit("the model did not give a non-empty final answer within 10 turns")
    if not charted:
        raise SystemExit("no chart came back, so chart.png was not written")
