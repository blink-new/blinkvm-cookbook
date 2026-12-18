# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai-agents==0.27.0"]
# ///
from agents import Agent, RunConfig, Runner, function_tool
from blinkvm import Sandbox

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n")

    @function_tool
    def run_python(code: str) -> str:
        """Run Python in a sandbox and return what it prints."""
        run = sbx.run_code(code, timeout=30)
        if run.error:
            return f"{run.error.name}: {run.error.value}"
        output = "".join(run.logs.stdout).strip()
        print(f"Sandbox prints: {output}")
        return output

    agent = Agent(name="Analyst", model="gpt-6.3-astra", tools=[run_python])
    question = (
        "Use run_python to print the sum of the cents column in /tmp/sales.csv. "
        "Report net sales in dollars."
    )
    result = Runner.run_sync(agent, question, max_turns=5, run_config=RunConfig(tracing_disabled=True))
    print(f"Agent: {result.final_output}")
