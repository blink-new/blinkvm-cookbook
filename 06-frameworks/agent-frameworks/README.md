# Give your agent framework a sandbox tool

Run Python on a sales CSV with the OpenAI Agents SDK, AI SDK, LangChain, Mastra, CrewAI, Agno, Pydantic AI or smolagents and check the answer in dollars.

**Done when:** the sandbox prints `18750` cents and the program verifies `Agent: $187.50 in net sales`.

![The agent's sandbox tool ran Python on sales.csv, which printed 18750 cents, and the agent answered $187.50 in net sales.](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 1–7 s plus the model's own time | under $0.001 | Python, TypeScript | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/agent-frameworks
   ```

4. Run the Python · OpenAI Agents SDK variant (uv, runs in about 7 s):

   ```sh
   cd openai-python && uv run main.py
   ```

   Other variants, from the same folder:

   - **TypeScript · OpenAI Agents SDK** (Node 22.18 or later, OPENAI_API_KEY, runs in about 1 s): `cd openai-typescript && npm install && node index.ts`
   - **TypeScript · AI SDK** (Node 22.18 or later, OPENAI_API_KEY, runs in about 1 s): `cd ai-sdk && npm install && node index.ts`
   - **Python · LangChain** (uv, OPENAI_API_KEY, runs in about 6 s): `cd langchain-python && uv run main.py`
   - **TypeScript · LangChain Deep Agents** (Node 22.18 or later, OPENAI_API_KEY, runs in about 2 s): `cd langchain-typescript && npm install && node index.ts`
   - **Python · CrewAI** (uv, OPENAI_API_KEY, runs in about 7 s): `cd crewai && uv run main.py`
   - **Python · Agno** (uv, OPENAI_API_KEY, runs in about 5 s): `cd agno && uv run main.py`
   - **Python · Pydantic AI** (uv, OPENAI_API_KEY, runs in about 6 s): `cd pydantic-ai && uv run main.py`
   - **Python · smolagents** (uv, OPENAI_API_KEY, runs in about 5 s): `cd smolagents && uv run main.py`
   - **TypeScript · Mastra** (Node 22.18 or later, OPENAI_API_KEY, runs in about 2 s): `cd mastra && npm install && node index.ts`

   No model key? From the cookbook root, `npm run recipe -- agent-frameworks:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `openai-python`, `openai-typescript`, `ai-sdk`, `langchain-python`, `langchain-typescript`, `crewai`, `agno`, `pydantic-ai`, `smolagents`, `mastra`; `npm run recipe -- agent-frameworks` runs them all.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python · OpenAI Agents SDK**: `cd openai-python && pip install blinkvm==1.0.6 openai-agents==0.27.0 && python main.py`
   - **Python · LangChain**: `cd langchain-python && pip install blinkvm==1.0.6 langchain==1.7.0 langchain-openai==1.8.11 && python main.py`
   - **Python · CrewAI**: `cd crewai && pip install blinkvm==1.0.6 crewai==1.15.52 && python main.py`
   - **Python · Agno**: `cd agno && pip install blinkvm==1.0.6 agno==3.3.4 openai==3.73.0 && python main.py`
   - **Python · Pydantic AI**: `cd pydantic-ai && pip install blinkvm==1.0.6 'pydantic-ai-slim[openai]==2.82.0' && python main.py`
   - **Python · smolagents**: `cd smolagents && pip install blinkvm==1.0.6 'smolagents[openai]==1.26.1' && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Give your agent framework a sandbox tool" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/agent-frameworks/openai-python
   3. uv run main.py
      If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- agent-frameworks:openai-python
   4. Done when: the sandbox prints `18750` cents and the program verifies `Agent: $187.50 in net sales`.
   Then explain how openai-python/main.py works and how I would use it in my project.
   ```

   </details>

## The code

### Python · OpenAI Agents SDK: `openai-python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai-agents==0.27.0"]
# ///
from agents import Agent, RunConfig, Runner, function_tool
from blinkvm import Sandbox

question = (
    "Use Python to print the sum of the cents column in /tmp/sales.csv. "
    "Reply with only the net sales in dollars as a decimal number."
)

with Sandbox.create("code-interpreter-v1", allow_internet_access=False, timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n")
    outputs = []

    @function_tool
    def run_python(code: str) -> str:
        """Run Python in a sandbox and return what it prints."""
        run = sbx.run_code(code, timeout=30)
        if run.error:
            return f"{run.error.name}: {run.error.value}"
        output = "".join(run.logs.stdout).strip()
        outputs.append(output)
        return output

    agent = Agent(name="Analyst", model="gpt-6.3-astra", tools=[run_python])
    result = Runner.run_sync(agent, question, max_turns=5, run_config=RunConfig(tracing_disabled=True))
    answer = float(result.final_output)
    if not outputs or outputs[-1] != "18750" or answer != 187.50:
        raise ValueError(f"Unexpected tool output {outputs} or answer {answer}")
    print(f"Sandbox prints: {outputs[-1]} cents")
    print(f"Agent: ${answer:.2f} in net sales")
```

The other variants:

- **TypeScript · OpenAI Agents SDK**: [`openai-typescript/index.ts`](openai-typescript/index.ts)
- **TypeScript · AI SDK**: [`ai-sdk/index.ts`](ai-sdk/index.ts)
- **Python · LangChain**: [`langchain-python/main.py`](langchain-python/main.py)
- **TypeScript · LangChain Deep Agents**: [`langchain-typescript/index.ts`](langchain-typescript/index.ts)
- **Python · CrewAI**: [`crewai/main.py`](crewai/main.py)
- **Python · Agno**: [`agno/main.py`](agno/main.py)
- **Python · Pydantic AI**: [`pydantic-ai/main.py`](pydantic-ai/main.py)
- **Python · smolagents**: [`smolagents/main.py`](smolagents/main.py)
- **TypeScript · Mastra**: [`mastra/index.ts`](mastra/index.ts)

## What you'll see

```text
Sandbox h-fe73c71d4011-f0e0c08103e1ec00 is ready
Sandbox prints: 18750 cents
Agent: $187.50 in net sales
```

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- `/tmp/sales.csv` holds three payments and a refund inside the sandbox. The agent gets the file path and column name.
- LangChain in Python gives `create_agent()` a `run_python` tool. LangChain Deep Agents in TypeScript uses `createDeepAgent()` with `execute`. Mastra uses its workspace command tool.
- Each program checks the tool’s total in cents and the agent’s answer in dollars, then deletes the sandbox. The OpenAI Agents SDK examples disable tracing to keep sales data out of exported traces.

## Next steps

- [Let Claude or GPT run Python to answer questions and draw charts](../../02-code-interpreter/model-code-interpreter/)
- [Let Claude Desktop, Cursor or any MCP client run code in sandboxes](../mcp-server/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
