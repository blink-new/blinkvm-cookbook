# Let Claude or an OpenAI model fill out a form on a Linux desktop

A model sees a sandbox's desktop in screenshots, clicks and types until a sign-up form in Chrome is sent, and the recipe checks what the form saved.

**Done when:** it prints `Form saved: name=Ada Lovelace, email=ada@example.com, plan=Team (all three match)` and keeps every screen the model saw in a new `screenshots/<time>-<random>/` folder.

![Screenshots from a real run, in order: the blank sign-up form in Chrome, the name and email typed in, the Team plan picked, and the thank-you page for Ada Lovelace](assets/result.gif)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 9–10 s plus the model's own time | under $0.001 | Python, TypeScript | a BlinkVM key, an Anthropic or an OpenAI key (optional, see below) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Set your Anthropic key (`export ANTHROPIC_API_KEY=...`) or your OpenAI key (`export OPENAI_API_KEY=...`). No model key? Step 4 has a command that runs it with the fixed reply CI uses.

3. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/05-browser-and-computer-use/computer-use
   ```

4. Run the Claude · Python variant with your Anthropic key (uv, runs in about 10 s):

   ```sh
   cd claude-python && uv run main.py
   ```

   Or run the OpenAI · Python variant with your OpenAI key (uv, runs in about 10 s):

   ```sh
   cd openai-python && uv run main.py
   ```

   Other variants, from the same folder:

   - **Claude · TypeScript** (Node 22.18 or later, ANTHROPIC_API_KEY, runs in about 9 s): `cd claude-typescript && npm install && node index.ts`
   - **OpenAI · TypeScript** (Node 22.18 or later, OPENAI_API_KEY, runs in about 9 s): `cd openai-typescript && npm install && node index.ts`

   No model key? From the cookbook root, `npm run recipe -- computer-use:<variant>` runs one variant with the fixed reply CI uses, where `<variant>` is `claude-python`, `claude-typescript`, `openai-python`, `openai-typescript`; `npm run recipe -- computer-use` runs them all.

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Claude · Python**: `cd claude-python && pip install anthropic==2.22.0 blinkvm==1.0.6 && python main.py`
   - **OpenAI · Python**: `cd openai-python && pip install blinkvm==1.0.6 openai==3.73.0 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Let Claude or an OpenAI model fill out a form on a Linux desktop" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/05-browser-and-computer-use/computer-use/claude-python
   3. uv run main.py
      If ANTHROPIC_API_KEY is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- computer-use:claude-python
   4. Done when: it prints `Form saved: name=Ada Lovelace, email=ada@example.com, plan=Team (all three match)` and keeps every screen the model saw in a new `screenshots/<time>-<random>/` folder.
   Then explain how claude-python/main.py works and how I would use it in my project.
   ```

   </details>

## The code

### Claude · Python: `claude-python/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["anthropic==2.22.0", "blinkvm==1.0.6"]
# ///
import json
import sys
from pathlib import Path

import anthropic
from blinkvm import Sandbox

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from desktop import open_form_desktop  # noqa: E402  (../desktop.py, shared with the OpenAI variant)

client = anthropic.Anthropic()  # reads ANTHROPIC_API_KEY
task = "Sign up for the beta with the form on the screen: name Ada Lovelace, email ada@example.com, Team plan."
expected = {"name": "Ada Lovelace", "email": "ada@example.com", "plan": "Team"}

# An Xfce desktop with Chrome and xdotool; it deletes itself after 5 minutes even if this program crashes.
with Sandbox.create("desktop", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    # Starts the sign-up form in Chrome; ../desktop.py runs each action with xdotool and takes screenshots.
    desktop = open_form_desktop(sbx)

    messages = [{"role": "user", "content": task}]
    for _ in range(30):
        reply = client.messages.create(
            model="claude-opus-5-5",
            max_tokens=16000,
            # Zoom needs image cropping this executor does not do, so it is turned off.
            tools=[{"type": "computer_toolset_20260801", "configs": {"zoom": {"enabled": False}}}],
            messages=messages,
        )
        messages.append({"role": "assistant", "content": reply.content})
        calls = [b for b in reply.content if b.type == "tool_use"]
        if not calls:
            for b in reply.content:
                if b.type == "text":
                    print(f"Claude: {b.text}")
            break
        # Run the turn's actions in order. Each gets one result, echoing toolset_name; after a failure the rest are skipped.
        results, failed = [], False
        for call in calls:
            result = {"type": "tool_result", "tool_use_id": call.id, "toolset_name": "computer"}
            if failed:
                results.append({**result, "content": "Not executed: an earlier computer action in this turn failed.", "is_error": True})
                continue
            print(f"Claude: {call.name} {json.dumps(call.input, separators=(',', ':'))}")
            try:
                results.append({**result, "content": desktop.claude(call.name, call.input)})
            except Exception as e:
                failed = True
                results.append({**result, "content": f"Error: {e}", "is_error": True})
        messages.append({"role": "user", "content": results})

    # Check what the form's server saved, not what Claude says it did.
    saved = desktop.submission()
    print(desktop.save_screenshots())
    for field, want in expected.items():
        if saved.get(field) != want:
            raise SystemExit(f"The form saved {field}={saved.get(field)!r}, expected {want!r}")
    print(f"Form saved: name={saved['name']}, email={saved['email']}, plan={saved['plan']} (all three match)")
```

Also used: [`desktop.py`](desktop.py).

The other variants:

- **Claude · TypeScript**: [`claude-typescript/index.ts`](claude-typescript/index.ts), [`desktop.ts`](desktop.ts)
- **OpenAI · Python**: [`openai-python/main.py`](openai-python/main.py), [`desktop.py`](desktop.py)
- **OpenAI · TypeScript**: [`openai-typescript/index.ts`](openai-typescript/index.ts), [`desktop.ts`](desktop.ts)

Also in this recipe: [`form_app.py`](form_app.py).

## What you'll see

```text
Sandbox h-e67a09daf5ce-9a93c511f73681cf is ready
Chrome shows a sign-up form on a 1024x768 desktop
Claude: screenshot {}
Claude: left_click {"coordinate":[520,201]}
Claude: type {"text":"Ada Lovelace"}
Claude: left_click {"coordinate":[520,303]}
Claude: type {"text":"ada@example.com"}
Claude: left_click {"coordinate":[712,407]}
Claude: screenshot {}
Claude: left_click {"coordinate":[520,493]}
Claude: screenshot {}
Claude: I signed Ada Lovelace up for the Team plan with ada@example.com, and the page now says "Thanks, Ada Lovelace!"
Saved 4 screenshots in screenshots/2026-12-18T12-47-14-xek1oe1y/
Form saved: name=Ada Lovelace, email=ada@example.com, plan=Team (all three match)
```

In CI, the model is replaced by a fixed script of replies (`mock` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.

## How it works

- `Sandbox.create("desktop")` starts a microVM with Xfce, Chrome and xdotool; `commands.run(..., { background: true })` starts the screen, the session, a small form server ([`form_app.py`](form_app.py)) and Chrome showing the form.
- Claude gets the `computer_toolset_20260801` tool: each `tool_use` block names one action (`screenshot`, `left_click`, `type`, `key`, ...), and every `tool_result` echoes `toolset_name: "computer"`. An OpenAI model gets the Responses API's `computer` tool: each `computer_call` holds a batch of `actions`, answered with a `computer_call_output` screenshot.
- Every action runs with `xdotool` through `commands.run`, and screenshots come from `scrot` through `files.read`. When the model stops asking for actions, the recipe reads the `submission.json` the form server wrote and checks each field against the expected values, failing on the first one that differs, so the check does not rely on the model's own report.

## Next steps

- [Watch and control a sandbox desktop from your browser](../live-desktop/)
- [Claude's computer use tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool)
- [OpenAI's computer use guide](https://developers.openai.com/api/docs/guides/tools-computer-use)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
