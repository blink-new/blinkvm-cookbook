# Run a local project's tests in a sandbox and stream the output

Upload a small Python package, watch each pytest result arrive and save the JUnit XML report on your computer.

**Done when:** pytest prints `5 passed` and the program saves `report.xml` with five test cases in the folder you ran it from.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/run-local-project/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/run-local-project/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { readFile, writeFile } from "node:fs/promises";
import { SandboxClient } from "@blinkdotnew/blinkvm";

const client = new SandboxClient();
const sbx = await client.create({ ttlSeconds: 300 });
console.log(`Sandbox ${sbx.id} is ready`);
try {
  await sbx.push("../project");
  const install = await sbx.exec("python3 -m pip install -q pytest==9.2.0");
  if (install.exitCode !== 0) throw new Error(install.stderr);

  const tests = await sbx.exec("python3 -u -m pytest -v --junitxml=report.xml", {
    cwd: "/work",
    onStdout: (chunk) => process.stdout.write(chunk),
    onStderr: (chunk) => process.stderr.write(chunk),
  });

  // Keep the report even if a test failed.
  await writeFile("report.xml", await sbx.files.read("/work/report.xml"));
  const xml = await readFile("report.xml", "utf8");
  const count = xml.match(/<testcase\b/g)?.length ?? 0;
  console.log(`Saved report.xml locally (${count} tests)`);
  process.exitCode = tests.exitCode;
} finally {
  await sbx.delete();
}
```

### Python: `python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import sys
from pathlib import Path
from xml.etree import ElementTree

from blinkvm import SandboxClient

client = SandboxClient()
with client.create(ttl_seconds=300) as sbx:
    print(f"Sandbox {sbx.id} is ready")
    sbx.push("../project")
    install = sbx.exec("python3 -m pip install -q pytest==9.2.0")
    if install.exit_code:
        raise RuntimeError(install.stderr)

    tests = sbx.exec(
        "python3 -u -m pytest -v --junitxml=report.xml",
        cwd="/work",
        on_stdout=lambda chunk: print(chunk, end="", flush=True),
        on_stderr=lambda chunk: print(chunk, end="", file=sys.stderr, flush=True),
    )

    # Keep the report even if a test failed.
    report = Path("report.xml")
    report.write_bytes(sbx.files.read("/work/report.xml"))
    count = len(ElementTree.parse(report).findall(".//testcase"))
    print(f"Saved report.xml locally ({count} tests)")
    sys.exit(tests.exit_code)
```

## What you'll see

```text
Sandbox h-6facc05f3187-8ff290e494f4a2a9 is ready
============================= test session starts ==============================
platform linux -- Python 3.12.16, pytest-9.2.0, pluggy-1.7.0 -- /usr/local/bin/python3
cachedir: .pytest_cache
rootdir: /work
collecting ... collected 5 items

test_slug.py::test_empty PASSED                                          [ 20%]
test_slug.py::test_single_word PASSED                                    [ 40%]
test_slug.py::test_spaces PASSED                                         [ 60%]
test_slug.py::test_punctuation PASSED                                    [ 80%]
test_slug.py::test_mixed_case PASSED                                     [100%]

--------------------- generated xml file: /work/report.xml ---------------------
============================== 5 passed in 0.02s ===============================
Saved report.xml locally (5 tests)
```

## How it works

- `SandboxClient.create` starts a sandbox with a five-minute lifetime. `push` uploads the [sample project](project/) to `/work` in one archive.
- `exec` runs pytest with verbose output. `onStdout` (Python `on_stdout`) forwards each chunk as it arrives.
- `files.read` downloads the JUnit report before cleanup, even when a test fails. The program counts the test cases in the local copy.

## Next steps

- [Share a web server with an expiring link](../preview-url/)
- [Upload and download files](https://blinkvm.dev/docs/sandboxes/files/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Run a local project's tests in a sandbox and stream the output" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/01-start-here/run-local-project/typescript
3. npm install && node index.ts
4. Done when: pytest prints `5 passed` and the program saves `report.xml` with five test cases in the folder you ran it from.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
