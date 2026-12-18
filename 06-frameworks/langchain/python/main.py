# /// script
# requires-python = ">=3.11"
# dependencies = ["blinkvm==1.0.6", "langchain==1.7.0", "langchain-openai==1.8.11"]
# ///
from blinkvm import Sandbox
from langchain.agents import create_agent
from langchain.tools import tool
from langchain_openai import ChatOpenAI

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/stock.json", '{"notebooks": 27, "pens": 80}')

    @tool
    def run_python(code: str) -> str:
        """Run Python in the inventory sandbox and return what it prints."""
        run = sbx.run_code(code, timeout=30)
        if run.error:
            return f"{run.error.name}: {run.error.value}"
        output = "".join(run.logs.stdout).strip()
        print(f"Sandbox prints: {output}")
        return output

    agent = create_agent(model=ChatOpenAI(model="gpt-6.3-astra"), tools=[run_python])
    question = "Use Python to read /tmp/stock.json. Print the number of notebooks to order to reach 40 in stock."
    result = agent.invoke({"messages": [{"role": "user", "content": question}]})
    print(f"Agent: {result['messages'][-1].text}")
