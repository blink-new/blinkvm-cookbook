# Run a local project's tests in a sandbox and stream the output

Upload a small Python package, watch each pytest result arrive and save the JUnit XML report on your computer.

**Done when:** pytest prints `5 passed` and the program saves `report.xml` with five test cases in the folder you ran it from.

![pytest in the sandbox: 5 of 5 tests passed (test_empty, test_single_word, test_spaces, test_punctuation, test_mixed_case), and report.xml was saved locally](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 4 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/01-start-here/run-local-project
   ```

3. Run the TypeScript variant (Node 22.18 or later, runs in about 4 s):

   ```sh
   cd typescript && npm install && node index.ts
   ```

   Other variants, from the same folder:

   - **Python** (uv, runs in about 4 s): `cd python && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Python**: `cd python && pip install blinkvm==1.0.6 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Run a local project's tests in a sandbox and stream the output" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/01-start-here/run-local-project/typescript
   3. npm install && node index.ts
   4. Done when: pytest prints `5 passed` and the program saves `report.xml` with five test cases in the folder you ran it from.
   Then explain how typescript/index.ts works and how I would use it in my project.
   ```

   </details>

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

The other variant:

- **Python**: [`python/main.py`](python/main.py)

## What you'll see

```text
Sandbox h-fe73c71d4011-5e0ea70d43a17d3b is ready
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

- This recipe uses `SandboxClient`, BlinkVM's native client, for its `push` (a whole folder in one archive) and streaming `exec`. `Sandbox`, used in the other start-here recipes, is the higher-level API over the same sandboxes; pick whichever reads better in your code.
- `SandboxClient.create` starts a sandbox with a five-minute lifetime. `push` uploads the [sample project](project/) to `/work` in one archive.
- `exec` runs pytest with verbose output. `onStdout` (Python `on_stdout`) forwards each chunk as it arrives.

<details><summary>More details</summary>

- `files.read` downloads the JUnit report before cleanup, even when a test fails. The program counts the test cases in the local copy.

</details>

## Next steps

- [Share a web server with an expiring link](../preview-url/)
- [Upload and download files](https://blinkvm.dev/docs/sandboxes/files/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
