# /// script
# requires-python = ">=3.11"
# dependencies = ["blinkvm==1.0.6", "smolagents[openai]==1.26.1"]
# ///
from blinkvm import Sandbox
from smolagents import OpenAIModel, ToolCallingAgent, tool
from smolagents.models import REMOVE_PARAMETER

question = "Use run_python to open /tmp/orders.txt. Print the count and names of the IDs that repeat, sorted by ID."

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/orders.txt", "A17\nB04\nA17\nC23\nB04\nB04\n")

    @tool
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

    # The agent uses final_answer to stop, so omit the optional stop sequences.
    model = OpenAIModel(model_id="gpt-6.3-astra", stop=REMOVE_PARAMETER)
    agent = ToolCallingAgent(tools=[run_python], model=model, max_steps=4, verbosity_level=0)
    print(f"Agent: {agent.run(question)}")
