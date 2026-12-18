# Let Claude or GPT run Python to answer questions and draw charts

Claude or an OpenAI model writes Python, a sandbox runs it, and you get the model's answer plus the matplotlib chart the code drew, saved as a PNG.

**Done when:** it prints what the sandbox's code printed (`Sandbox prints: ...`), saves the chart as `chart.png`, and prints the model's answer.

![A line chart the model's code drew in the sandbox: $10,000 growing at 7% a year to $76,122.55 after 30 years](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | Claude · TypeScript, Claude · Python, GPT · TypeScript, GPT · Python | a BlinkVM key, an Anthropic or an OpenAI key (optional, see below), an Anthropic or OpenAI key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   export ANTHROPIC_API_KEY=...   # for the Claude variants
   export OPENAI_API_KEY=...      # for the GPT variants
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`) or your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- model-code-interpreter` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/model-code-interpreter
   ```

4. Run any variant:

   - **Claude · TypeScript** (Node 22.18 or later): `cd claude/typescript && npm install && node index.ts`
   - **Claude · Python** (uv): `cd claude/python && uv run main.py`. No uv? `pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`
   - **GPT · TypeScript** (Node 22.18 or later): `cd openai/typescript && npm install && node index.ts`
   - **GPT · Python** (uv): `cd openai/python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 openai==3.73.0 && python main.py`

## The code

### Claude · TypeScript: `claude/typescript/index.ts`

```ts
import { writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const tools: Anthropic.Tool[] = [
  {
    name: "run_python",
    description:
      "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. " +
      "matplotlib is installed: call plt.show() and the user gets the chart.",
    input_schema: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
    },
  },
];
const question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth.";

// A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
  for (let turn = 0; turn < 10; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4096,
      tools,
      messages,
    });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      for (const b of reply.content) if (b.type === "text") console.log(`Claude: ${b.text}`);
      break;
    }
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      const { code } = call.input as { code: string };
      console.log(`Claude runs:\n${code}`);
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      let output = run.error
        ? `${run.error.name}: ${run.error.value}`
        : [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
      console.log(`Sandbox prints: ${output}`);
      // A chart comes back as a base64 PNG result; save it here and tell Claude it was shown.
      for (const r of run.results) {
        if (!r.png) continue;
        const png = Buffer.from(r.png, "base64");
        writeFileSync("chart.png", png);
        console.log(`Saved the chart to chart.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
        output += "\n[The chart was shown to the user.]";
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: output, is_error: Boolean(run.error) });
    }
    messages.push({ role: "user", content: results });
  }
} finally {
  await sbx.kill();
}
```

<details>
<summary><b>Claude · Python</b>: <code>claude/python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import base64
import struct

import anthropic
from blinkvm import Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
tools = [
    {
        "name": "run_python",
        "description": "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. "
        "matplotlib is installed: call plt.show() and the user gets the chart.",
        "input_schema": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
        },
    }
]
question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth."

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    messages = [{"role": "user", "content": question}]
    for _ in range(10):
        reply = client.messages.create(model="claude-opus-5-5", max_tokens=4096, tools=tools, messages=messages)
        messages.append({"role": "assistant", "content": reply.content})
        calls = [b for b in reply.content if b.type == "tool_use"]
        if not calls:
            for b in reply.content:
                if b.type == "text":
                    print(f"Claude: {b.text}")
            break
        results = []
        for call in calls:
            code = call.input["code"]
            print(f"Claude runs:\n{code}")
            run = sbx.run_code(code, timeout=30)
            if run.error:
                output = f"{run.error.name}: {run.error.value}"
            else:
                output = ("".join(run.logs.stdout) + (run.text or "")).strip()
            print(f"Sandbox prints: {output}")
            # A chart comes back as a base64 PNG result; save it here and tell Claude it was shown.
            for r in run.results:
                if not r.png:
                    continue
                png = base64.b64decode(r.png)
                with open("chart.png", "wb") as f:
                    f.write(png)
                width, height = struct.unpack(">II", png[16:24])
                print(f"Saved the chart to chart.png ({width}x{height} pixels)")
                output += "\n[The chart was shown to the user.]"
            results.append(
                {"type": "tool_result", "tool_use_id": call.id, "content": output, "is_error": bool(run.error)}
            )
        messages.append({"role": "user", "content": results})
```

</details>

<details>
<summary><b>GPT · TypeScript</b>: <code>openai/typescript/index.ts</code></summary>

```ts
import { writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";
import OpenAI from "openai";
import { toResponseInputItems } from "openai/lib/responses/ResponseInputItems";

const openai = new OpenAI(); // reads OPENAI_API_KEY
const tools: OpenAI.Responses.Tool[] = [
  {
    type: "function",
    name: "run_python",
    description:
      "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. " +
      "matplotlib is installed: call plt.show() and the user gets the chart.",
    parameters: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
      additionalProperties: false,
    },
    strict: true,
  },
];
const question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth.";

// A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const input: OpenAI.Responses.ResponseInput = [{ role: "user", content: question }];
  for (let turn = 0; turn < 10; turn++) {
    const response = await openai.responses.create({ model: "gpt-6.3-astra", input, tools });
    input.push(...toResponseInputItems(response.output));
    const calls = response.output.filter((item) => item.type === "function_call");
    if (calls.length === 0) {
      console.log(`GPT: ${response.output_text}`);
      break;
    }
    for (const call of calls) {
      const { code } = JSON.parse(call.arguments) as { code: string };
      console.log(`GPT runs:\n${code}`);
      const run = await sbx.runCode(code, { timeoutMs: 30_000 });
      let output = run.error
        ? `${run.error.name}: ${run.error.value}`
        : [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
      console.log(`Sandbox prints: ${output}`);
      // A chart comes back as a base64 PNG result; save it here and tell the model it was shown.
      for (const r of run.results) {
        if (!r.png) continue;
        const png = Buffer.from(r.png, "base64");
        writeFileSync("chart.png", png);
        console.log(`Saved the chart to chart.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
        output += "\n[The chart was shown to the user.]";
      }
      input.push({ type: "function_call_output", call_id: call.call_id, output });
    }
  }
} finally {
  await sbx.kill();
}
```

</details>

<details>
<summary><b>GPT · Python</b>: <code>openai/python/main.py</code></summary>

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "openai==3.73.0"]
# ///
import base64
import json
import struct

from blinkvm import Sandbox
from openai import OpenAI

client = OpenAI()  # reads OPENAI_API_KEY
tools = [
    {
        "type": "function",
        "name": "run_python",
        "description": "Run Python in a Jupyter kernel and return what it prints. Variables persist between calls. "
        "matplotlib is installed: call plt.show() and the user gets the chart.",
        "parameters": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
            "additionalProperties": False,
        },
        "strict": True,
    }
]
question = "What is $10,000 worth after 30 years at 7% a year, compounded yearly? Draw a chart of the growth."

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    items = [{"role": "user", "content": question}]
    for _ in range(10):
        response = client.responses.create(model="gpt-6.3-astra", input=items, tools=tools)
        items += response.output
        calls = [item for item in response.output if item.type == "function_call"]
        if not calls:
            print(f"GPT: {response.output_text}")
            break
        for call in calls:
            code = json.loads(call.arguments)["code"]
            print(f"GPT runs:\n{code}")
            run = sbx.run_code(code, timeout=30)
            if run.error:
                output = f"{run.error.name}: {run.error.value}"
            else:
                output = ("".join(run.logs.stdout) + (run.text or "")).strip()
            print(f"Sandbox prints: {output}")
            # A chart comes back as a base64 PNG result; save it here and tell the model it was shown.
            for r in run.results:
                if not r.png:
                    continue
                png = base64.b64decode(r.png)
                with open("chart.png", "wb") as f:
                    f.write(png)
                width, height = struct.unpack(">II", png[16:24])
                print(f"Saved the chart to chart.png ({width}x{height} pixels)")
                output += "\n[The chart was shown to the user.]"
            items.append({"type": "function_call_output", "call_id": call.call_id, "output": output})
```

</details>

## What you'll see

```text
Sandbox h-ccedbe231a4c-7f8404546c4d222a is ready
Claude runs:
import matplotlib.pyplot as plt

years = list(range(31))
balance = [10_000 * 1.07**y for y in years]
print(f"After 30 years: ${balance[-1]:,.2f}")

fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
ax.plot(years, balance, color="#2563eb", linewidth=2.5)
ax.fill_between(years, balance, color="#2563eb", alpha=0.12)
ax.set_title("$10,000 growing at 7% a year")
ax.set_xlabel("Year")
ax.yaxis.set_major_formatter(lambda v, _: f"${v:,.0f}")
ax.grid(alpha=0.3)
ax.spines[["top", "right"]].set_visible(False)
plt.show()
Sandbox prints: After 30 years: $76,122.55
Saved the chart to chart.png (1059x645 pixels)
Claude: After 30 years at 7% a year, $10,000 grows to $76,122.55, about 7.6 times what you put in. The chart shows the growth speeding up as interest earns interest.
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- The model gets one tool, `run_python`: a tool in Claude's Messages API, or a `function` tool in OpenAI's Responses API (`responses.create`). Each call it makes is run with `runCode` (Python: `run_code`) in a `code-interpreter-v1` sandbox, which has pandas, numpy and matplotlib installed.
- A chart the code shows comes back in the run's `results` as a base64 `png`; the recipe writes it to `chart.png` and tells the model it was shown.
- What the code printed goes back to the model (Claude: a `tool_result`; OpenAI: a `function_call_output` with the call's `call_id`), and the loop ends when the model answers in text. An exception comes back as data, so the model can fix its code. The kernel keeps variables between calls, like a notebook.

## Next steps

- [Run notebook cells that keep their state, in six languages](../stateful-notebook/)
- [Run untrusted AI code with no internet and a hard timeout](../untrusted-code/)
- [Turn a CSV into charts with pandas and matplotlib](../csv-to-charts/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let Claude or GPT run Python to answer questions and draw charts" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   Then: export ANTHROPIC_API_KEY=...   # for the Claude variants
   Then: export OPENAI_API_KEY=...      # for the GPT variants
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/model-code-interpreter/claude/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- model-code-interpreter
4. Done when: it prints what the sandbox's code printed (`Sandbox prints: ...`), saves the chart as `chart.png`, and prints the model's answer.
Then explain how claude/typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
