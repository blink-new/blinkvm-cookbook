# Give a CrewAI, agno, pydantic-ai or smolagents agent a sandbox tool

Choose a Python framework and let its agent count duplicate order IDs in a file inside a BlinkVM sandbox.

**Done when:** the sandbox prints `2 A17 B04` and the agent identifies both repeated order IDs.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | CrewAI, Agno, Pydantic AI, smolagents | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key: `export OPENAI_API_KEY=...`. No key? From the cookbook root, `npm run recipe -- python-agent-frameworks` runs this recipe with the same fixed model reply CI uses.

3. Run it:

   **CrewAI** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/python-agent-frameworks/crewai
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 crewai==1.15.52 && python main.py`

   **Agno** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/python-agent-frameworks/agno
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 agno==3.3.4 openai==3.73.0 && python main.py`

   **Pydantic AI** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/python-agent-frameworks/pydantic-ai
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 'pydantic-ai-slim[openai]==2.82.0' && python main.py`

   **smolagents** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/python-agent-frameworks/smolagents
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 'smolagents[openai]==1.26.1' && python main.py`

## The code

### CrewAI: `crewai/main.py`

```python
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
```

### Agno: `agno/main.py`

```python
# /// script
# requires-python = ">=3.11"
# dependencies = ["blinkvm==1.0.6", "agno==3.3.4", "openai==3.73.0"]
# ///
from blinkvm import Sandbox
from agno.agent import Agent
from agno.models.openai import OpenAIChat

question = "Use run_python to open /tmp/orders.txt. Print the count and names of the IDs that repeat, sorted by ID."

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/orders.txt", "A17\nB04\nA17\nC23\nB04\nB04\n")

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

    agent = Agent(model=OpenAIChat(id="gpt-6.3-astra"), tools=[run_python], tool_call_limit=4)
    print(f"Agent: {agent.run(question).content}")
```

### Pydantic AI: `pydantic-ai/main.py`

```python
# /// script
# requires-python = ">=3.11"
# dependencies = ["blinkvm==1.0.6", "pydantic-ai-slim[openai]==2.82.0"]
# ///
from blinkvm import Sandbox
from pydantic_ai import Agent

question = "Use run_python to open /tmp/orders.txt. Print the count and names of the IDs that repeat, sorted by ID."

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/orders.txt", "A17\nB04\nA17\nC23\nB04\nB04\n")

    agent = Agent("openai:gpt-6.3-astra")

    @agent.tool_plain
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

    print(f"Agent: {agent.run_sync(question).output}")
```

### smolagents: `smolagents/main.py`

```python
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
```

## What you'll see

```text
Sandbox h-5a6e12405df8-f0e0c0457321cdb0 is ready
Sandbox prints: 2 A17 B04
Agent: Two order IDs repeat: A17 and B04.
```

In CI, an OpenAI model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key. Everything that happens in the sandbox runs for real. With your own key, an OpenAI model writes the code, so its words and code will differ.

## How it works

- Each script writes six order IDs to `/tmp/orders.txt` in a new sandbox. One ID occurs twice and another occurs three times.
- CrewAI and smolagents use `@tool`, Agno accepts a function in `tools`, and Pydantic AI registers it with `@agent.tool_plain`.
- `run_python` calls `sbx.run_code()` with a 30-second timeout and sends the count and IDs back to the agent. Leaving the `with` block deletes the sandbox.

## Next steps

- [Give a LangChain agent a Python sandbox](../langchain/)
- [Give an OpenAI Agents SDK agent a sandbox tool](../openai-agents/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Give a CrewAI, agno, pydantic-ai or smolagents agent a sandbox tool" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/python-agent-frameworks/crewai
3. uv run main.py
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- python-agent-frameworks
4. Done when: the sandbox prints `2 A17 B04` and the agent identifies both repeated order IDs.
Then explain how crewai/main.py works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
