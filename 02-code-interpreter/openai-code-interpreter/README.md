# Give OpenAI models a Python code interpreter with tool calling

An OpenAI model calls a run_python function through the Responses API, a sandbox runs the code, and the model answers from the real output and chart.

**Done when:** it prints `Sandbox prints: 78,498 primes below 1,000,000`, saves `chart.png`, and prints the model's answer.

![A bar chart the model's code drew in the sandbox: primes in each block of 100,000 numbers, from 9,592 below 100,000 down to 7,224 in the last block](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 3 s | under $0.001 | TypeScript, Python | a BlinkVM key, an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your OpenAI key (`export OPENAI_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- openai-code-interpreter` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/openai-code-interpreter
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `pip install blinkvm==1.0.6 openai==3.73.0 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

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
      "numpy and matplotlib are installed: call plt.show() and the user gets the chart.",
    parameters: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
      additionalProperties: false,
    },
    strict: true,
  },
];
const question = "How many primes are there below 1,000,000? Chart how many fall in each block of 100,000.";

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
      console.log(`Model: ${response.output_text}`);
      break;
    }
    for (const call of calls) {
      const { code } = JSON.parse(call.arguments) as { code: string };
      console.log(`Model runs:\n${code}`);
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

<details>
<summary><b>Python</b>: <code>python/main.py</code></summary>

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
        "numpy and matplotlib are installed: call plt.show() and the user gets the chart.",
        "parameters": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
            "additionalProperties": False,
        },
        "strict": True,
    }
]
question = "How many primes are there below 1,000,000? Chart how many fall in each block of 100,000."

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    items = [{"role": "user", "content": question}]
    for _ in range(10):
        response = client.responses.create(model="gpt-6.3-astra", input=items, tools=tools)
        items += response.output
        calls = [item for item in response.output if item.type == "function_call"]
        if not calls:
            print(f"Model: {response.output_text}")
            break
        for call in calls:
            code = json.loads(call.arguments)["code"]
            print(f"Model runs:\n{code}")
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
Sandbox h-a249d984c2f5-7611733e42c2122a is ready
Model runs:
import matplotlib.pyplot as plt
import numpy as np

n = 1_000_000
is_prime = np.ones(n, dtype=bool)
is_prime[:2] = False
for i in range(2, int(n**0.5) + 1):
    if is_prime[i]:
        is_prime[i * i :: i] = False
primes = np.flatnonzero(is_prime)
per_block = np.bincount(primes // 100_000)
print(f"{len(primes):,} primes below 1,000,000")
print("Per block of 100,000:", ", ".join(f"{c:,}" for c in per_block))

fig, ax = plt.subplots(figsize=(8, 4.5), dpi=150)
labels = [f"{i * 100}k" for i in range(10)]
ax.bar(labels, per_block, color="#10a37f")
ax.bar_label(ax.containers[0], fmt="{:,.0f}", fontsize=8, padding=2)
ax.set_title("Primes in each block of 100,000 numbers")
ax.set_xlabel("Block starting at")
ax.set_ylim(0, per_block.max() * 1.12)
ax.spines[["top", "right"]].set_visible(False)
plt.show()
Sandbox prints: 78,498 primes below 1,000,000
Per block of 100,000: 9,592, 8,392, 8,013, 7,863, 7,678, 7,560, 7,445, 7,408, 7,323, 7,224
Saved the chart to chart.png (1039x646 pixels)
Model: There are 78,498 primes below 1,000,000. They thin out slowly: 9,592 fall below 100,000 and 7,224 between 900,000 and 1,000,000, as the chart shows.
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- `run_python` is a `function` tool in the Responses API (`responses.create`). Each `function_call` item the model returns is run with `runCode` (Python: `run_code`) in a `code-interpreter-v1` sandbox.
- What the code printed goes back as a `function_call_output` item with the call's `call_id`; the loop ends when the model answers in text (`output_text`). An exception comes back as data, so the model can fix its code.
- A chart the code shows comes back in the run's `results` as a base64 `png`, which the recipe saves to `chart.png`. The kernel keeps variables between calls, like a notebook.

## Next steps

- [Let Claude run Python to answer questions and draw charts](../claude-code-interpreter/)
- [Run untrusted AI code with no internet and a hard timeout](../untrusted-code/)
- [Run notebook cells that keep their state, in six languages](../stateful-notebook/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Give OpenAI models a Python code interpreter with tool calling" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/openai-code-interpreter/typescript
3. npm install && node index.ts
   If OPENAI_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- openai-code-interpreter
4. Done when: it prints `Sandbox prints: 78,498 primes below 1,000,000`, saves `chart.png`, and prints the model's answer.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
