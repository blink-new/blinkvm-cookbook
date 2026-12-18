# /// script
# requires-python = ">=3.11"
# dependencies = ["blinkvm==1.0.6", "smolagents[openai]==1.26.1"]
# ///
from blinkvm import Sandbox
from smolagents import OpenAIModel, ToolCallingAgent, tool
from smolagents.models import REMOVE_PARAMETER

question = (
    "Use Python to print the sum of the cents column in /tmp/sales.csv. "
    "Reply with only the net sales in dollars as a decimal number."
)

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n")
    outputs = []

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
        outputs.append(output)
        return output

    # The agent uses final_answer to stop, so omit the optional stop sequences.
    model = OpenAIModel(model_id="gpt-6.3-astra", stop=REMOVE_PARAMETER)
    agent = ToolCallingAgent(tools=[run_python], model=model, max_steps=4, verbosity_level=0)
    answer = float(agent.run(question))
    if not outputs or outputs[-1] != "18750" or answer != 187.50:
        raise ValueError(f"Unexpected tool output {outputs} or answer {answer}")
    print(f"Sandbox prints: {outputs[-1]} cents")
    print(f"Agent: ${answer:.2f} in net sales")
