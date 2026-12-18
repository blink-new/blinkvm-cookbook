# Run notebook cells that keep their state, in six languages

Send cells one at a time to Python, JavaScript, TypeScript, R, Java and Bash kernels in one sandbox; each kernel keeps its variables between cells.

**Done when:** it prints `Total: 41.75` from a list set in an earlier cell, `1.2 million` from a package installed at run time, and one result from each of the six languages.

![One sandbox kept state across cells in six languages: Python total 41.75, JavaScript SANDBOX KERNEL CELL, TypeScript 12.566, R mean 79, Java sum 5050, Bash hello from Linux](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/stateful-notebook
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 10 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 10 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Run notebook cells that keep their state, in six languages" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/stateful-notebook/typescript
   3. npm install && node index.ts
   4. Done when: it prints `Total: 41.75` from a list set in an earlier cell, `1.2 million` from a package installed at run time, and one result from each of the six languages.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";

// Each cell runs in its language's kernel, which keeps variables, imports and installed packages between cells.
// %%capture hides pip's progress output; an install that fails shows up as an ImportError in the next cell.
const cells: Array<{ language: string; code: string }> = [
  { language: "python", code: "prices = [12.5, 8.0, 21.25]\nprint(len(prices), 'prices stored')" },
  { language: "python", code: "print('Total:', sum(prices))" },
  { language: "python", code: "%%capture\n%pip install humanize==4.17.0" },
  { language: "python", code: "import humanize\nprint(humanize.intword(1_234_567))" },
  { language: "javascript", code: "const words = ['sandbox', 'kernel', 'cell'];" },
  { language: "javascript", code: "words.map((w) => w.toUpperCase()).join(' ')" },
  { language: "typescript", code: "const area = (r: number): number => Math.PI * r ** 2;" },
  { language: "typescript", code: "Math.round(area(2) * 1000) / 1000" },
  { language: "r", code: "scores <- c(71, 88, 93, 64)" },
  { language: "r", code: "cat('Mean score:', mean(scores), '\\n')" },
  { language: "java", code: "int total = 0;\nfor (int i = 1; i <= 100; i++) total += i;" },
  { language: "java", code: "System.out.println(\"Sum of 1..100: \" + total);" },
  { language: "bash", code: "export GREETING=hello" },
  { language: "bash", code: "echo \"$GREETING from $(uname -s), $((2 ** 10)) bytes in a KiB\"" },
];

const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  for (const [i, { language, code }] of cells.entries()) {
    const run = await sbx.runCode(code, { language, timeoutMs: 120_000 });
    console.log(`[${language}] ${code.split("\n").at(-1)}`);
    if (run.error) {
      // A cell that raises comes back as data, not an exception: stop here and fail the program.
      console.error(`Cell ${i + 1} (${language}) failed: ${run.error.name}: ${run.error.value}`);
      process.exitCode = 1;
      break;
    }
    const output = [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
    if (output) console.log(`  -> ${output}`);
  }
} finally {
  await sbx.kill();
}
```

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-d23eb912a0d2-1ea03e729a189931 is ready
[python] print(len(prices), 'prices stored')
  -> 3 prices stored
[python] print('Total:', sum(prices))
  -> Total: 41.75
[python] %pip install humanize==4.17.0
[python] print(humanize.intword(1_234_567))
  -> 1.2 million
[javascript] const words = ['sandbox', 'kernel', 'cell'];
[javascript] words.map((w) => w.toUpperCase()).join(' ')
  -> "SANDBOX KERNEL CELL"
[typescript] const area = (r: number): number => Math.PI * r ** 2;
[typescript] Math.round(area(2) * 1000) / 1000
  -> 12.566
[r] scores <- c(71, 88, 93, 64)
[r] cat('Mean score:', mean(scores), '\n')
  -> Mean score: 79
[java] for (int i = 1; i <= 100; i++) total += i;
[java] System.out.println("Sum of 1..100: " + total);
  -> Sum of 1..100: 5050
[bash] export GREETING=hello
[bash] echo "$GREETING from $(uname -s), $((2 ** 10)) bytes in a KiB"
  -> hello from Linux, 1024 bytes in a KiB
```

## How it works

- `runCode(code, { language })` (Python: `run_code(code, language=...)`) sends one cell to that language's kernel in a `code-interpreter-v1` sandbox: `python`, `javascript`, `typescript`, `r`, `java` or `bash`.
- Each language has its own kernel, which keeps variables, functions and imports until the sandbox is deleted. In every language one cell defines a value and a later cell reads it (`prices`, `words`, `area`, `scores`, `total`, `GREETING`), and a `%pip install` cell adds a package the next cell imports with no restart.
- A cell's printed output is in `logs.stdout`, and its last expression's value is the result marked `isMainResult` (Python: `run.text`). A cell that raises comes back in `error`; the recipe stops there and exits 1, naming the language and the cell.

## Next steps

- [Turn a CSV into charts with pandas and matplotlib](../csv-to-charts/)
- [Let Claude or GPT run Python to answer questions and draw charts](../model-code-interpreter/)
- [The code interpreter reference: languages, contexts and timeouts](https://blinkvm.dev/docs/sandboxes/templates/code-interpreter/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
