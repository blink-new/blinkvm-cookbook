# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import anthropic
from blinkvm import Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
tools = [
    {
        "name": "run_python",
        "description": "Run Python in a sandbox and return what it prints. Variables persist between calls.",
        "input_schema": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
        },
    }
]
question = "What is the 30th Fibonacci number, and how many of the first 30 are even?"

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    messages = [{"role": "user", "content": question}]
    for _ in range(10):
        reply = client.messages.create(model="claude-opus-5-5", max_tokens=2048, tools=tools, messages=messages)
        messages.append({"role": "assistant", "content": reply.content})
        calls = [b for b in reply.content if b.type == "tool_use"]
        if not calls:
            for b in reply.content:
                if b.type == "text":
                    print(f"Claude: {b.text}")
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
            results.append(
                {"type": "tool_result", "tool_use_id": call.id, "content": output, "is_error": bool(run.error)}
            )
        messages.append({"role": "user", "content": results})
