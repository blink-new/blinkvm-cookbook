# Let Claude or GPT run Python to answer questions and draw charts

Claude or an OpenAI model writes Python, a sandbox runs it, and you get the model's answer plus the matplotlib chart the code drew, saved as a PNG.

**Done when:** it prints what the sandbox's code printed (`Sandbox prints: ...`), saves the chart as `chart.png`, and prints the model's answer.

![A line chart the model's code drew in the sandbox: $10,000 growing at 7% a year to $76,122.55 after 30 years](assets/result.png)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 1–2 s plus the model's own time | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic or an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`) or your OpenAI key (`export OPENAI_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/model-code-interpreter
   ```

4. Run the Claude · TypeScript variant with your Anthropic key (Node 22.18 or later, runs in about 1 s):

   ```sh
   cd claude/typescript && npm install && node index.ts
   ```

   Or run the GPT · TypeScript variant with your OpenAI key (Node 22.18 or later, runs in about 1 s):

   ```sh
   cd openai/typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Claude · Python** (uv, ANTHROPIC_API_KEY, runs in about 2 s): `cd claude/python && uv run main.py`
   - **GPT · Python** (uv, OPENAI_API_KEY, runs in about 2 s): `cd openai/python && uv run main.py`

   No model key? From the cookbook root, `npm run recipe -- model-code-interpreter:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `claude-typescript`, `claude-python`, `openai-typescript`, `openai-python`; `npm run recipe -- model-code-interpreter` runs them all.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Claude · Python**: `cd claude/python && pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`
   - **GPT · Python**: `cd openai/python && pip install blinkvm==1.0.6 openai==3.73.0 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Let Claude or GPT run Python to answer questions and draw charts" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/model-code-interpreter/claude/typescript
   3. npm install && node index.ts
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- model-code-interpreter:claude-typescript
   4. Done when: it prints what the sandbox's code printed (`Sandbox prints: ...`), saves the chart as `chart.png`, and prints the model's answer.
   Then explain how claude/typescript/index.ts works and how I would use it in my project.
   ```

   </details>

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
  let answered = false;
  let charted = false;
  for (let turn = 0; turn < 10 && !answered; turn++) {
    const reply = await anthropic.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 4096,
      tools,
      messages,
    });
    messages.push({ role: "assistant", content: reply.content });
    const calls = reply.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    if (calls.length === 0) {
      const text = reply.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
      if (text) console.log(`Claude: ${text}`);
      answered = text !== "";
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
      // A chart comes back as a base64 PNG result; save it to chart.png and tell Claude it was saved there.
      for (const r of run.results) {
        if (!r.png) continue;
        const png = Buffer.from(r.png, "base64");
        writeFileSync("chart.png", png);
        console.log(`Saved the chart to chart.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
        output += "\n[The chart was saved as chart.png for the user.]";
        charted = true;
      }
      results.push({ type: "tool_result", tool_use_id: call.id, content: output, is_error: Boolean(run.error) });
    }
    messages.push({ role: "user", content: results });
  }
  // The recipe promises an answer and a chart: fail loudly if either is missing.
  if (!answered) throw new Error("Claude did not give a non-empty final answer within 10 turns");
  if (!charted) throw new Error("no chart came back, so chart.png was not written");
} finally {
  await sbx.kill();
}
```

The other variants:

- **Claude · Python**: [`claude/python/main.py`](claude/python/main.py)
- **GPT · TypeScript**: [`openai/typescript/index.ts`](openai/typescript/index.ts)
- **GPT · Python**: [`openai/python/main.py`](openai/python/main.py)

## What you'll see

```text
Sandbox h-48624497517b-5d3ee3bbd40fa343 is ready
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

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- The model gets one tool, `run_python`: a tool in Claude's Messages API, or a `function` tool in OpenAI's Responses API (`responses.create`). Each call it makes is run with `runCode` (Python: `run_code`) in a `code-interpreter-v1` sandbox, which has pandas, numpy and matplotlib installed.
- A chart the code draws with `plt.show()` comes back in the run's `results` as a base64 `png`; the recipe saves it to `chart.png` and tells the model the chart was saved there.
- What the code printed goes back to the model (Claude: a `tool_result`; OpenAI: a `function_call_output` with the call's `call_id`), and the loop ends when the model answers in text. An exception comes back as data, so the model can fix its code. The kernel keeps variables between calls, like a notebook.

## Next steps

- [Run notebook cells that keep their state, in six languages](../stateful-notebook/)
- [Run untrusted AI code with no internet and a hard timeout](../untrusted-code/)
- [Turn a CSV into charts with pandas and matplotlib](../csv-to-charts/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
