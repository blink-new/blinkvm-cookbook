# Let Claude run Python to answer questions and draw charts

Claude writes Python, a sandbox runs it, and you get Claude's answer plus the matplotlib chart the code drew, saved as a PNG.

**Done when:** it prints `Sandbox prints: After 30 years: $76,122.55`, saves `chart.png`, and prints Claude's answer.

![A line chart Claude's code drew in the sandbox: $10,000 growing at 7% a year to $76,122.55 after 30 years](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 s | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- claude-code-interpreter` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/claude-code-interpreter
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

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
<summary><b>Python</b>: <code>python/main.py</code></summary>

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

## What you'll see

```text
Sandbox h-d23eb912a0d2-a3ba442b7e9c94dd is ready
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

- The `run_python` tool tells Claude it can run Python; each `tool_use` block Claude returns is run with `runCode` (Python: `run_code`) in a `code-interpreter-v1` sandbox, which has pandas, numpy and matplotlib installed.
- A chart the code shows comes back in the run's `results` as a base64 `png`; the recipe writes it to `chart.png` and tells Claude it was shown.
- What the code printed goes back to Claude as a `tool_result`, and the loop ends when Claude answers in text. An exception comes back as data with `is_error`, so Claude can fix its code. The kernel keeps variables between calls, like a notebook.

## Next steps

- [Keep notebook state between runs, in six languages](../stateful-notebook/)
- [Give OpenAI models a Python code interpreter](../openai-code-interpreter/)
- [Run untrusted AI code with no internet and a hard timeout](../untrusted-code/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let Claude run Python to answer questions and draw charts" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/claude-code-interpreter/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- claude-code-interpreter
4. Done when: it prints `Sandbox prints: After 30 years: $76,122.55`, saves `chart.png`, and prints Claude's answer.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
