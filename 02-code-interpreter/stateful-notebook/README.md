# Run notebook cells that keep their state, in six languages

Send cells one at a time to Python, JavaScript, TypeScript, R, Java and Bash kernels in one sandbox; each kernel keeps its variables between cells.

**Done when:** it prints `Total: 41.75` from a list set in an earlier cell, `1.2 million` from a package installed at run time, and one result from each of the six languages.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/stateful-notebook/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/stateful-notebook/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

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
  for (const { language, code } of cells) {
    const run = await sbx.runCode(code, { language, timeoutMs: 120_000 });
    const output = run.error
      ? `${run.error.name}: ${run.error.value}`
      : [...run.logs.stdout, run.results.find((r) => r.isMainResult)?.text ?? ""].join("").trim();
    console.log(`[${language}] ${code.split("\n").at(-1)}`);
    if (output) console.log(`  -> ${output}`);
  }
} finally {
  await sbx.kill();
}
```

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
from blinkvm import Sandbox

# Each cell runs in its language's kernel, which keeps variables, imports and installed packages between cells.
# %%capture hides pip's progress output; an install that fails shows up as an ImportError in the next cell.
cells = [
    ("python", "prices = [12.5, 8.0, 21.25]\nprint(len(prices), 'prices stored')"),
    ("python", "print('Total:', sum(prices))"),
    ("python", "%%capture\n%pip install humanize==4.17.0"),
    ("python", "import humanize\nprint(humanize.intword(1_234_567))"),
    ("javascript", "const words = ['sandbox', 'kernel', 'cell'];"),
    ("javascript", "words.map((w) => w.toUpperCase()).join(' ')"),
    ("typescript", "const area = (r: number): number => Math.PI * r ** 2;"),
    ("typescript", "Math.round(area(2) * 1000) / 1000"),
    ("r", "scores <- c(71, 88, 93, 64)"),
    ("r", "cat('Mean score:', mean(scores), '\\n')"),
    ("java", "int total = 0;\nfor (int i = 1; i <= 100; i++) total += i;"),
    ("java", 'System.out.println("Sum of 1..100: " + total);'),
    ("bash", "export GREETING=hello"),
    ("bash", 'echo "$GREETING from $(uname -s), $((2 ** 10)) bytes in a KiB"'),
]

with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    for language, code in cells:
        run = sbx.run_code(code, language=language, timeout=120)
        if run.error:
            output = f"{run.error.name}: {run.error.value}"
        else:
            output = ("".join(run.logs.stdout) + (run.text or "")).strip()
        print(f"[{language}] {code.splitlines()[-1]}")
        if output:
            print(f"  -> {output}")
```

## What you'll see

```text
Sandbox h-b4d442872c61-a63fc6866678a5bb is ready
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
- Each language has its own kernel, which keeps variables, functions and imports until the sandbox is deleted. In every language one cell defines a value and a later cell reads it: `prices`, `words`, `area`, `scores`, `total` and `GREETING`.
- `%pip install` in a Python cell installs a package into the running kernel; the next cell imports it with no restart.
- A cell's printed output is in `logs.stdout`, and the value of its last expression is the result marked `isMainResult` (Python: `run.text`).

## Next steps

- [Turn a CSV into charts with pandas and matplotlib](../csv-to-charts/)
- [Let Claude or GPT run Python to answer questions and draw charts](../model-code-interpreter/)
- [The code interpreter reference: languages, contexts and timeouts](https://blinkvm.dev/docs/sandboxes/templates/code-interpreter/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run notebook cells that keep their state, in six languages" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/stateful-notebook/typescript
3. npm install && node index.ts
4. Done when: it prints `Total: 41.75` from a list set in an earlier cell, `1.2 million` from a package installed at run time, and one result from each of the six languages.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>This recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
