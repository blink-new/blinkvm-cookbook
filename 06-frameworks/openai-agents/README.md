# Give an OpenAI Agents SDK agent a sandbox tool

Ask an agent to calculate net sales from a CSV file that only its Python tool can read inside a BlinkVM sandbox.

**Done when:** the sandbox prints `18750` and the agent reports `$187.50` in net sales.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | Python, TypeScript | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- openai-agents` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/06-frameworks/openai-agents
   ```

4. Run any variant:

   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install blinkvm==1.0.6 openai-agents==0.27.0 && python main.py`
   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`

## The code

### Python: `python/main.py`

```python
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
```

<details>
<summary><b>TypeScript</b>: <code>typescript/index.ts</code></summary>

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";
import { Agent, Runner, tool } from "@openai/agents";
import { z } from "zod";

const sbx = await Sandbox.create("code-interpreter-v1", {
  allowInternetAccess: false,
  timeoutMs: 5 * 60_000,
});
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/tmp/sales.csv", "cents\n12000\n4500\n3750\n-1500\n");

  const runPython = tool({
    name: "run_python",
    description: "Run Python in a sandbox and return what it prints.",
    parameters: z.object({ code: z.string() }),
    async execute({ code }) {
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      if (run.error) return `${run.error.name}: ${run.error.value}`;
      const output = run.logs.stdout.join("").trim();
      console.log(`Sandbox prints: ${output}`);
      return output;
    },
  });

  const agent = new Agent({ name: "Analyst", model: "gpt-6.3-astra", tools: [runPython] });
  const runner = new Runner({ tracingDisabled: true });
  const question = "Use run_python to print the sum of the cents column in /tmp/sales.csv. Report net sales in dollars.";
  const result = await runner.run(agent, question, { maxTurns: 5 });
  console.log(`Agent: ${result.finalOutput}`);
} finally {
  await sbx.kill();
}
```

</details>

## What you'll see

```text
Sandbox h-a89d9e2ff1d1-f0e0c0971500dbb0 is ready
Sandbox prints: 18750
Agent: Net sales were $187.50.
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- `files.write()` puts three payments and a refund in `/tmp/sales.csv`. The agent gets the path and the column name.
- `@function_tool` in Python and `tool()` in TypeScript expose `run_python`. The sandbox runs the code with internet access disabled and returns the printed total or a Python error.
- `Runner` sends the result to the model for the dollar conversion. Tracing is disabled to keep the code and sales data out of exported traces.

## Next steps

- [Give an AI SDK agent a sandbox tool](../vercel-ai-sdk/)
- [Run Python in a stateful kernel](https://blinkvm.dev/docs/sandboxes/templates/code-interpreter/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Give an OpenAI Agents SDK agent a sandbox tool" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/06-frameworks/openai-agents/python
3. uv run main.py
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- openai-agents
4. Done when: the sandbox prints `18750` and the agent reports `$187.50` in net sales.
Then explain how python/main.py works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
