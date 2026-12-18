# Turn a prompt into a running web app with a live preview

Ask Claude to build a React tip calculator, check the bill split in Chromium and share the running app with a signed link.

**Done when:** Chromium changes **People** from 3 to 4 and the script prints `3 people: $38.40`, `4 people: $28.80` and the preview host.

![The React tip calculator splits a $96 bill with a 20% tip between three people at $38.40 each.](assets/result.png)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 10 s | under $0.001 | TypeScript, Python | a BlinkVM key, an Anthropic key (optional, see below) |

Time and cost are measured in CI, where nothing waits. In a terminal, the recipe keeps the signed preview link live for 60 s, which adds 60 s and about $0.0010.

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`). No key? From the cookbook root, `npm run recipe -- prompt-to-app` runs every variant with the same fixed model reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/04-app-previews/prompt-to-app
   ```

4. Run any variant:

   - **TypeScript** (Node 22.18 or later): `cd typescript && npm install && node index.ts`
   - **Python** (uv): `cd python && uv run main.py`. No uv? `cd python && pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import Anthropic from "@anthropic-ai/sdk";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const client = new Anthropic();
const model = "claude-opus-5-5";
const tools: Anthropic.Tool[] = [{
  name: "preview",
  description: "Preview a complete src/App.tsx with a default export. Use only React and inline styles or CSS in a style tag.",
  input_schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
}];
const messages: Anthropic.MessageParam[] = [{
  role: "user",
  content: "Build a tip calculator with an h1 of “Tip calculator”. " +
    "Start with a $96 bill, a 20% tip and 3 people. " +
    "Use a number input labeled “People”. " +
    "Show the per-person total in a single <output> as USD with a dollar sign and two decimals. " +
    "Recalculate on input. " +
    "Summarize the preview test in one sentence.",
}];
const reply = await client.messages.create({
  model, tools, messages, max_tokens: 4096,
  tool_choice: { type: "tool", name: "preview", disable_parallel_tool_use: true },
});
const call = reply.content.find(b => b.type === "tool_use");
if (!call || call.name !== "preview") throw new Error("Expected a preview tool call");

const sbx = await start("vite-react");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/src/App.tsx", (call.input as { code: string }).code);
  const url = new URL(await sbx.ports.previewUrl(5173));

  const browser = await start("playwright");
  let proof: string;
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    await browser.files.write("/tmp/check.py", `import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"])
    print(page.get_by_role("heading", name="Tip calculator", exact=True, level=1).inner_text())
    people = page.get_by_label("People", exact=True)
    total = page.locator("output")
    expect(people).to_have_value("3")
    expect(total).to_be_visible()
    expect(total).to_have_text("$38.40")
    print("3 people:", total.inner_text())
    people.fill("4")
    expect(people).to_have_value("4")
    expect(total).to_have_text("$28.80")
    expect(total).to_be_visible()
    print("4 people:", total.inner_text())
    browser.close()
`);
    const result = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 60_000,
    });
    proof = result.stdout.trim();
    console.log("Browser read:", proof);
  } finally {
    await browser.kill();
  }

  messages.push({ role: "assistant", content: reply.content });
  messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: proof }] });
  const answer = await client.messages.create({ model, tools, messages, max_tokens: 512, tool_choice: { type: "none" } });
  for (const b of answer.content) if (b.type === "text") console.log("Claude:", b.text);
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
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
import sys
import time
from urllib.parse import urlsplit

import anthropic
from blinkvm import Sandbox, SandboxError


def start(template):
    # The first start of a template can return 503 while it warms up.
    deadline = time.monotonic() + 75
    while True:
        try:
            return Sandbox.create(template, timeout=300)
        except SandboxError as error:
            if error.status != 503 or time.monotonic() >= deadline:
                raise
            time.sleep(3)


client = anthropic.Anthropic()
model = "claude-opus-5-5"
tools = [{
    "name": "preview",
    "description": "Preview a complete src/App.tsx with a default export. Use only React and inline styles or CSS in a style tag.",
    "input_schema": {"type": "object", "properties": {"code": {"type": "string"}}, "required": ["code"]},
}]
messages = [{
    "role": "user",
    "content": (
        "Build a tip calculator with an h1 of “Tip calculator”. "
        "Start with a $96 bill, a 20% tip and 3 people. "
        "Use a number input labeled “People”. "
        "Show the per-person total in a single <output> as USD with a dollar sign and two decimals. "
        "Recalculate on input. "
        "Summarize the preview test in one sentence."
    ),
}]
reply = client.messages.create(
    model=model, tools=tools, messages=messages, max_tokens=4096,
    tool_choice={"type": "tool", "name": "preview", "disable_parallel_tool_use": True},
)
call = next((b for b in reply.content if b.type == "tool_use" and b.name == "preview"), None)
if not call:
    raise RuntimeError("Expected a preview tool call")

with start("vite-react") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/app/src/App.tsx", call.input["code"])
    url = urlsplit(sbx.ports.preview_url(5173))

    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"])
    print(page.get_by_role("heading", name="Tip calculator", exact=True, level=1).inner_text())
    people = page.get_by_label("People", exact=True)
    total = page.locator("output")
    expect(people).to_have_value("3")
    expect(total).to_be_visible()
    expect(total).to_have_text("$38.40")
    print("3 people:", total.inner_text())
    people.fill("4")
    expect(people).to_have_value("4")
    expect(total).to_have_text("$28.80")
    expect(total).to_be_visible()
    print("4 people:", total.inner_text())
    browser.close()
''')
        result = browser.commands.run(
            "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=60
        )
        proof = result.stdout.strip()
        print("Browser read:", proof)

    messages.append({"role": "assistant", "content": reply.content})
    tool_result = {"type": "tool_result", "tool_use_id": call.id, "content": proof}
    messages.append({"role": "user", "content": [tool_result]})
    answer = client.messages.create(
        model=model, tools=tools, messages=messages, max_tokens=512, tool_choice={"type": "none"}
    )
    for block in answer.content:
        if block.type == "text":
            print("Claude:", block.text)
    print("Preview host:", url.netloc)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
```

</details>

## What you'll see

```text
Sandbox h-ccedbe231a4c-d76e1b2b8232de1d is ready
Browser sandbox h-a1008e7c91e9-b554edf058a03f8d is ready
Browser read: Tip calculator
3 people: $38.40
4 people: $28.80
Claude: Changing People from 3 to 4 reduced the cost per person from $38.40 to $28.80.
Preview host: 5173-h-ccedbe231a4c-d76e1b2b8232de1d.blinkvm.dev
```

In CI, the model is replaced by a fixed reply (`mock` in [recipe.json](recipe.json)) that asks for the same tool call every time, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model writes the code, so its words and code will differ.

## How it works

- Claude calls `preview` with a React component. `files.write` replaces `src/App.tsx` in a running `vite-react` sandbox. `ports.previewUrl` (Python `ports.preview_url`) signs the link.
- In a `playwright` sandbox, Chromium changes **People** from 3 to 4. The script sends the heading and both totals back to Claude as a `tool_result`.
- With only a BlinkVM key, run `npm run recipe -- prompt-to-app` from the cookbook root. A fixed Claude reply supplies the component for the same live preview and Chromium test in both languages.
- The same preview code works with `nextjs` or `vue`. For Next.js, request a client component for `src/app/page.tsx` and use port 3000. For Vue, request `src/App.vue` and keep port 5173.

## Next steps

- [Build an AI data analyst web app with Next.js](../ai-data-analyst-app/)
- [Let Claude or GPT run Python to answer questions and draw charts](../../02-code-interpreter/model-code-interpreter/)
- [Share a port with a signed URL](https://blinkvm.dev/docs/sandboxes/ports/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Turn a prompt into a running web app with a live preview" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/04-app-previews/prompt-to-app/typescript
3. npm install && node index.ts
   If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- prompt-to-app
4. Done when: Chromium changes **People** from 3 to 4 and the script prints `3 people: $38.40`, `4 people: $28.80` and the preview host.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
