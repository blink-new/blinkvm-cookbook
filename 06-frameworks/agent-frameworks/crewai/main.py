# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["blinkvm==1.0.6", "crewai==1.15.52"]
# ///
import logging

from blinkvm import Sandbox
from crewai import Agent, LLM
from crewai.events.utils.console_formatter import set_suppress_console_output
from crewai.tools import tool

set_suppress_console_output(True)
logging.getLogger("crewai.llms.base_llm").setLevel(logging.ERROR)

question = (
    "Use Python to print the sum of the cents column in /tmp/sales.csv. "
    "Reply with only the net sales in dollars as a decimal number."
)

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n")
    outputs = []

    @tool("run_python")
    def run_python(code: str) -> str:
        """Run Python in the sandbox and return what it prints."""
        run = sbx.run_code(code, timeout=30)
        if run.error:
            return f"{run.error.name}: {run.error.value}"
        output = "".join(run.logs.stdout).strip()
        outputs.append(output)
        return output

    agent = Agent(
        role="Sales analyst",
        goal="Calculate net sales using Python.",
        backstory="You reconcile payments and refunds.",
        llm=LLM(model="openai/gpt-6.3-astra", context_window_size=1_050_000),
        tools=[run_python],
        max_iter=5,
    )
    answer = float(agent.kickoff(question).raw)
    if not outputs or outputs[-1] != "18750" or answer != 187.50:
        raise ValueError(f"Unexpected tool output {outputs} or answer {answer}")
    print(f"Sandbox prints: {outputs[-1]} cents")
    print(f"Agent: ${answer:.2f} in net sales")
