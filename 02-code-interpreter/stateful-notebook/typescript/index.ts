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
