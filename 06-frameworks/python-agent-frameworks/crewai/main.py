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

question = "Use run_python to open /tmp/orders.txt. Print the count and names of the IDs that repeat, sorted by ID."

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/orders.txt", "A17\nB04\nA17\nC23\nB04\nB04\n")

    @tool("run_python")
    def run_python(code: str) -> str:
        """Run Python in the sandbox and return what it prints.

        Args:
            code: Python source to execute.
        """
        run = sbx.run_code(code, timeout=30)
        if run.error:
            return f"{run.error.name}: {run.error.value}"
        output = "".join(run.logs.stdout).strip()
        print(f"Sandbox prints: {output}")
        return output

    agent = Agent(
        role="Order auditor",
        goal="Identify duplicate orders using Python.",
        backstory="You check the order log for data entry errors.",
        llm=LLM(model="openai/gpt-6.3-astra", context_window_size=1_050_000),
        tools=[run_python],
        max_iter=5,
    )
    print(f"Agent: {agent.kickoff(question).raw}")
