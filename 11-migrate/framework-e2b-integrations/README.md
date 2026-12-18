# Keep your framework's E2B integration and run it on BlinkVM

Inspect AI, smolagents, OpenAI Agents and NeMo Gym run their E2B integrations on BlinkVM with two settings; OpenAI Agents also needs E2B_VALIDATE_API_KEY=false.

**Done when:** each tab prints the result its sandbox step computed, such as `Agent answer from the sandbox: 3628810` for smolagents.

![Two settings, E2B_API_KEY=$BLINK_SANDBOX_API_KEY and E2B_DOMAIN=blinkvm.dev, run the E2B integrations of Inspect AI, smolagents and NeMo Gym on BlinkVM; OpenAI Agents also needs E2B_VALIDATE_API_KEY=false. Inspect AI's sandbox printed 42 and its eval reported success, accuracy 1.0](assets/card.svg)

| Runs in (after installing) | Sandbox cost per run (estimate) | Languages | You need |
| --- | --- | --- | --- |
| about 4–10 s | under $0.001 | Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   export E2B_API_KEY=$BLINK_SANDBOX_API_KEY
   export E2B_DOMAIN=blinkvm.dev
   ```

2. Get the code:

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/framework-e2b-integrations
   ```

3. Run the Inspect AI variant (uv, runs in about 10 s):

   ```sh
   cd inspect-ai && uv run main.py
   ```

   Other variants, from the same folder:

   - **smolagents** (uv, runs in about 4 s): `cd smolagents && uv run main.py`
   - **OpenAI Agents** (uv, runs in about 5 s): `cd openai-agents && uv run main.py`
   - **NeMo Gym** (uv, runs in about 4 s): `cd nemo-gym && uv run main.py`

   <details><summary>More ways to run it</summary>

   No uv? The same with pip:

   - **Inspect AI**: `cd inspect-ai && pip install inspect-ai==0.3.298 inspect-sandboxes==0.6.2 e2b==2.68.0 && python main.py`
   - **smolagents**: `cd smolagents && pip install 'smolagents[e2b]==1.26.1' e2b==2.68.0 e2b-code-interpreter==2.11.15 && python main.py`
   - **OpenAI Agents**: `cd openai-agents && pip install 'openai-agents[e2b]==0.27.0' && python main.py`
   - **NeMo Gym**: `cd nemo-gym && pip install 'nemo-gym[sandbox]==0.7.0' e2b==2.52.1 && python main.py`

   Or paste this prompt into your coding agent:

   ```text
   Run the BlinkVM cookbook recipe "Keep your framework's E2B integration and run it on BlinkVM" and show me the result.
   1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
      Then: export E2B_API_KEY=$BLINK_SANDBOX_API_KEY
      Then: export E2B_DOMAIN=blinkvm.dev
   2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/inspect-ai
   3. uv run main.py
   4. Done when: it prints `Sandbox printed: 42` and `Eval status: success, accuracy 1.0`.
   Then explain how inspect-ai/main.py works and how I would use it in my project.
   ```

   </details>

## The code

### Inspect AI: `inspect-ai/main.py`

```python
# /// script
# requires-python = ">=3.12"
# dependencies = ["inspect-ai==0.3.298", "inspect-sandboxes==0.6.2", "e2b==2.68.0"]
# ///
# Inspect AI's sandbox="e2b" (from inspect-sandboxes), unchanged. E2B_API_KEY holds a BlinkVM key and
# E2B_DOMAIN=blinkvm.dev. The built-in mockllm model stands in for a real one, so no model key is needed.
import tempfile

from inspect_ai import Task, eval
from inspect_ai.dataset import Sample
from inspect_ai.scorer import includes
from inspect_ai.solver import solver
from inspect_ai.util import sandbox


@solver
def run_in_sandbox():
    async def solve(state, generate):
        await sandbox().write_file("answer.py", "print(6 * 7)")
        result = await sandbox().exec(["python3", "answer.py"])
        state.output.completion = result.stdout
        return state

    return solve


task = Task(dataset=[Sample(input="What is 6 * 7?", target="42")], solver=run_in_sandbox(), scorer=includes(), sandbox="e2b")
[log] = eval(task, model="mockllm/model", log_dir=tempfile.mkdtemp(), display="none")
print(f"Sandbox printed: {log.samples[0].output.completion.strip()}")
print(f"Eval status: {log.status}, accuracy {log.results.scores[0].metrics['accuracy'].value}")
```

The other variants:

- **smolagents**: [`smolagents/main.py`](smolagents/main.py)
- **OpenAI Agents**: [`openai-agents/main.py`](openai-agents/main.py)
- **NeMo Gym**: [`nemo-gym/main.py`](nemo-gym/main.py)

## What you'll see

```text
Sandbox printed: 42
Eval status: success, accuracy 1.0
```

## How it works

- Set `E2B_API_KEY` to your BlinkVM sandbox key and `E2B_DOMAIN=blinkvm.dev`. Inspect AI, smolagents and NeMo Gym need only those two settings; their E2B integrations then create sandboxes on BlinkVM, with the framework code unchanged.
- Inspect AI runs a task with `sandbox="e2b"` from `inspect-sandboxes` and the built-in `mockllm/model`. smolagents runs a `CodeAgent` with `executor_type="e2b"` and a scripted model.
- The OpenAI Agents SDK's `E2BSandboxClient` makes the session a `SandboxAgent` works in, and NeMo Gym's `E2BProvider` is the provider its YAML config selects.

<details><summary>More details</summary>

- The OpenAI Agents tab also needs `E2B_VALIDATE_API_KEY=false`: `openai-agents[e2b]` pins `e2b` 2.31.0, whose client checks the key's format and rejects a BlinkVM key before sending it, so the tab sets it in code. NeMo Gym 0.7.0 works with `e2b` up to 2.52.1 and needs Python 3.13.14 or later, below 3.14.

</details>

## Next steps

- [Run your existing E2B code on BlinkVM by changing two settings](../from-e2b/)
- [Give your agent framework a sandbox tool](../../06-frameworks/agent-frameworks/)
- [Migrate from E2B](https://blinkvm.dev/docs/migrate/e2b/)

<sub>CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
