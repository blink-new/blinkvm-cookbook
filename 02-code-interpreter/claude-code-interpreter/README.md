# Let Claude run Python to answer questions

Claude writes Python, a sandbox runs it, and Claude answers with the result.

**Done when:** it prints `Sandbox prints: 514229 10`, the output of the code Claude asked to run, and Claude's answer.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key: `export ANTHROPIC_API_KEY=...`. No key? From the cookbook root, `npm run recipe -- claude-code-interpreter` runs this recipe with the same fixed model reply CI uses.

3. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/claude-code-interpreter/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/claude-code-interpreter/python
   uv run main.py
   ```

   No uv? `pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { Sandbox } from "@blinkdotnew/blinkvm";

const anthropic = new Anthropic(); // reads ANTHROPIC_API_KEY
const tools: Anthropic.Tool[] = [
  {
    name: "run_python",
    description: "Run Python in a sandbox and return what it prints. Variables persist between calls.",
    input_schema: {
      type: "object",
      properties: { code: { type: "string", description: "The Python code to run" } },
      required: ["code"],
    },
  },
];
const question = "What is the 30th Fibonacci number, and how many of the first 30 are even?";

// A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: question }];
  for (let turn = 0; turn < 10; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2048,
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
      const output = run.error
        ? `${run.error.name}: ${run.error.value}`
        : [...run.logs.stdout, run.text ?? ""].join("").trim();
      console.log(`Sandbox prints: ${output}`);
      results.push({ type: "tool_result", tool_use_id: call.id, content: output, is_error: Boolean(run.error) });
    }
    messages.push({ role: "user", content: results });
  }
} finally {
  await sbx.kill();
}
```

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import anthropic
from blinkvm import Sandbox

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
tools = [
    {
        "name": "run_python",
        "description": "Run Python in a sandbox and return what it prints. Variables persist between calls.",
        "input_schema": {
            "type": "object",
            "properties": {"code": {"type": "string", "description": "The Python code to run"}},
            "required": ["code"],
        },
    }
]
question = "What is the 30th Fibonacci number, and how many of the first 30 are even?"

# A Python kernel in a microVM; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    messages = [{"role": "user", "content": question}]
    for _ in range(10):
        reply = client.messages.create(model="claude-opus-5-5", max_tokens=2048, tools=tools, messages=messages)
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
            results.append(
                {"type": "tool_result", "tool_use_id": call.id, "content": output, "is_error": bool(run.error)}
            )
        messages.append({"role": "user", "content": results})
```

## What you'll see

```text
Sandbox h-f1f4f3d671c1-f1be439667c44469 is ready
Claude runs:
a, b = 0, 1
fibs = []
for _ in range(30):
    fibs.append(a)
    a, b = b, a + b
print(fibs[-1], sum(1 for f in fibs if f % 2 == 0))
Sandbox prints: 514229 10
Claude: The 30th Fibonacci number is 514229, and 10 of the first 30 are even.
```

In CI, Claude is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key. Everything that happens in the sandbox runs for real. With your own key, Claude writes the code, so its words and code will differ.

## How it works

- The `run_python` tool tells Claude it can run Python; each `tool_use` block Claude returns is run with `runCode` (Python: `run_code`) in a `code-interpreter-v1` sandbox.
- The kernel keeps variables and imports between calls, like a notebook, so Claude can build on earlier results.
- What the code printed goes back to Claude as a `tool_result`, and the loop ends when Claude answers in text. An exception comes back as data with `is_error`, so Claude can fix its code.

## Next steps

- [Keep notebook state between runs, in six languages](../stateful-notebook/)
- [Give OpenAI models a Python code interpreter](../openai-code-interpreter/)
- [Run untrusted AI code with no internet and a hard timeout](../untrusted-code/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let Claude run Python to answer questions" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/claude-code-interpreter/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- claude-code-interpreter
4. Done when: it prints `Sandbox prints: 514229 10`, the output of the code Claude asked to run, and Claude's answer.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
