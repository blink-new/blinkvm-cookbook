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
    for i, (language, code) in enumerate(cells, start=1):
        run = sbx.run_code(code, language=language, timeout=120)
        print(f"[{language}] {code.splitlines()[-1]}")
        if run.error:
            # A cell that raises comes back as data, not an exception: stop here and fail the program.
            raise SystemExit(f"Cell {i} ({language}) failed: {run.error.name}: {run.error.value}")
        output = ("".join(run.logs.stdout) + (run.text or "")).strip()
        if output:
            print(f"  -> {output}")
