# Give a LangChain or LangGraph agent a Python sandbox

Have a LangChain agent read a JSON inventory file and calculate how many notebooks to order, using a Python tool or the Deep Agents sandbox backend.

**Done when:** the sandbox prints `13` and the agent recommends ordering 13 notebooks.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 3 s | under $0.001 | Python, TypeScript | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- langchain` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/langchain
   ```

4. Run any variant:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 langchain==1.7.0 langchain-openai==1.8.11 && python main.py`
   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### Python: `python/main.py`

```python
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
```

<details>
<summary><b>TypeScript</b>: <code>typescript/index.ts</code></summary>

```ts
import { BlinkVMSandbox } from "@blinkdotnew/langchain-blinkvm";
import { ChatOpenAI } from "@langchain/openai";
import { createDeepAgent } from "deepagents";

const sandbox = await BlinkVMSandbox.create({
  initialFiles: { "/tmp/stock.json": '{"notebooks": 27, "pens": 80}' },
  lifetime: 300,
  timeout: 30,
  allowInternetAccess: false,
});
try {
  console.log(`Sandbox ${sandbox.id} is ready`);
  const agent = createDeepAgent({
    model: new ChatOpenAI({ model: "gpt-6.3-astra" }),
    backend: sandbox,
    systemPrompt: "Run Python with the execute tool and python3.",
  });
  const question = "Use Python to read /tmp/stock.json. Print the number of notebooks to order to reach 40 in stock.";
  const result = await agent.invoke({ messages: [{ role: "user", content: question }] });
  for (const message of result.messages) {
    if (message.type === "tool" && message.name === "execute") {
      console.log(`Sandbox prints: ${message.text.trim()}`);
    }
  }
  console.log(`Agent: ${result.messages.at(-1)?.text}`);
} finally {
  await sandbox.close();
}
```

</details>

## What you'll see

```text
Sandbox h-8640472b76d0-f0e0c0580879d8f0 is ready
Sandbox prints: 13
Agent: Order 13 more notebooks to reach 40.
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- The recipe puts `stock.json` in the sandbox. The model receives the target quantity and the file path.
- Python uses `create_agent()` with a single `@tool` function. It calls `run_code()` and returns the printed value or the Python error.
- TypeScript passes `BlinkVMSandbox` to `createDeepAgent()` as its `backend`. The built-in `execute` tool runs `python3` there, and `close()` deletes the sandbox.
- Both agents run on LangGraph. To reuse the Python tool in any LangGraph graph, add `ToolNode([run_python])` from `langgraph.prebuilt` while the sandbox is open.

## Next steps

- [Give a Mastra agent a BlinkVM workspace](../mastra/)
- [Try the sandbox tool in four Python frameworks](../python-agent-frameworks/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Give a LangChain or LangGraph agent a Python sandbox" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/langchain/python
3. uv run main.py
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- langchain
4. Done when: the sandbox prints `13` and the agent recommends ordering 13 notebooks.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
