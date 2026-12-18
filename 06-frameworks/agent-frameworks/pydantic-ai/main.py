# /// script
# requires-python = ">=3.11"
# dependencies = ["blinkvm==1.0.6", "pydantic-ai-slim[openai]==2.82.0"]
# ///
from blinkvm import Sandbox
from pydantic_ai import Agent

question = (
    "Use Python to print the sum of the cents column in /tmp/sales.csv. "
    "Reply with only the net sales in dollars as a decimal number."
)

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n")
    outputs = []

    agent = Agent("openai:gpt-6.3-astra")

    @agent.tool_plain
    def run_python(code: str) -> str:
        """Run Python in the sandbox and return what it prints."""
        run = sbx.run_code(code, timeout=30)
        if run.error:
            return f"{run.error.name}: {run.error.value}"
        output = "".join(run.logs.stdout).strip()
        outputs.append(output)
        return output

    answer = float(agent.run_sync(question).output)
    if not outputs or outputs[-1] != "18750" or answer != 187.50:
        raise ValueError(f"Unexpected tool output {outputs} or answer {answer}")
    print(f"Sandbox prints: {outputs[-1]} cents")
    print(f"Agent: ${answer:.2f} in net sales")
