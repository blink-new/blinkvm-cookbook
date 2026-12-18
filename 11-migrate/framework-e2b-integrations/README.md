# Keep your framework's E2B integration and run it on BlinkVM

Inspect AI, smolagents, AG2, the OpenAI Agents SDK and NeMo Gym each ship an E2B sandbox integration; two environment variables point it at BlinkVM with no code change.

**Done when:** each tab prints the result its sandbox step computed, such as `Agent answer from the sandbox: 3628810` for smolagents.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 7 s | under $0.001 | Inspect AI, smolagents, AG2, OpenAI Agents, NeMo Gym | a BlinkVM key, `E2B_API_KEY=$BLINK_SANDBOX_API_KEY` and `E2B_DOMAIN=blinkvm.dev` exported (OpenAI Agents also `E2B_VALIDATE_API_KEY=false`) |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **Inspect AI** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/inspect-ai
   uv run main.py
   ```

   No uv? `pip install inspect-ai==0.3.298 inspect-sandboxes==0.6.2 e2b==2.68.0 && python main.py`

   **smolagents** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/smolagents
   uv run main.py
   ```

   No uv? `pip install 'smolagents[e2b]==1.26.1' e2b==2.68.0 e2b-code-interpreter==2.11.15 && python main.py`

   **AG2** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/ag2
   uv run main.py
   ```

   No uv? `pip install ag2==1.4.3 e2b==2.68.0 && python main.py`

   **OpenAI Agents** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/openai-agents
   uv run main.py
   ```

   No uv? `pip install 'openai-agents[e2b]==0.27.0' && python main.py`

   **NeMo Gym** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/nemo-gym
   uv run main.py
   ```

   No uv? `pip install 'nemo-gym[sandbox]==0.7.0' e2b==2.52.1 && python main.py`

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

### smolagents: `smolagents/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["smolagents[e2b]==1.26.1", "e2b==2.68.0", "e2b-code-interpreter==2.11.15"]
# ///
# smolagents' own E2B executor, unchanged. E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
from smolagents import CodeAgent
from smolagents.models import ChatMessage, Model

ACTION = """Thought: compute it in the sandbox.
<code>
import math
n = math.factorial(10) + sum(range(5))
print("computed", n)
final_answer(n)
</code>"""


# A stand-in model that always answers with the code above, so this runs with no model key.
class ScriptedModel(Model):
    def generate(self, messages, stop_sequences=None, response_format=None, tools_to_call_from=None, **kwargs):
        return ChatMessage(role="assistant", content=ACTION)


agent = CodeAgent(tools=[], model=ScriptedModel(model_id="scripted"), executor_type="e2b", max_steps=2, verbosity_level=-1)
try:
    sbx = agent.python_executor.sandbox
    print(f"smolagents started sandbox {sbx.sandbox_id} at {sbx.connection_config.api_url}")
    answer = agent.run("What is 10! + sum(range(5))?")
    print(f"Agent answer from the sandbox: {answer}")
finally:
    agent.cleanup()
    print("Sandbox killed")
```

### AG2: `ag2/main.py`

```python
# /// script
# requires-python = ">=3.11"
# dependencies = ["ag2==1.4.3", "e2b==2.68.0"]
# ///
# AG2's own E2B environment, unchanged. E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
import asyncio

from ag2.extensions.e2b import E2BEnvironment
from ag2.tools import SandboxCodeTool
from ag2.tools.sandbox.adapter.code import CodeAdapter


async def main():
    env = E2BEnvironment(sandbox_timeout=300)
    try:
        # What an agent's SandboxCodeTool runs: CodeAdapter over the E2B environment.
        SandboxCodeTool(env, languages=("python", "bash"))
        code = CodeAdapter(env, languages=("python", "bash"))
        py = await code.run("import math; print(math.factorial(10) + sum(range(5)))", "python")
        async with env.open() as sbx:
            print(f"AG2 started sandbox {sbx.sandbox_id} at {sbx._sandbox.connection_config.api_url}")
        print(f"Python printed: {py.output.strip()}")
        sh = await code.run("echo $((6 * 7)) > answer.txt && cat answer.txt", "bash")
        print(f"Bash printed: {sh.output.strip()}")
    finally:
        await env.aclose()
        print("Sandbox killed")


asyncio.run(main())
```

### OpenAI Agents: `openai-agents/main.py`

```python
# /// script
# requires-python = ">=3.10"
# dependencies = ["openai-agents[e2b]==0.27.0"]
# ///
# The OpenAI Agents SDK's own E2B sandbox client, unchanged. E2B_API_KEY holds a BlinkVM key, E2B_DOMAIN=blinkvm.dev,
# and E2B_VALIDATE_API_KEY=false because openai-agents[e2b] pins e2b 2.31.0, which checks the key's format locally.
import asyncio
import io
from pathlib import Path

from agents.extensions.sandbox.e2b import E2BSandboxClient, E2BSandboxClientOptions
from agents.sandbox.manifest import Manifest


async def main():
    client = E2BSandboxClient()
    # The session a SandboxAgent works in when a run uses RunConfig(sandbox=SandboxRunConfig(client=client)).
    session = await client.create(options=E2BSandboxClientOptions(sandbox_type="e2b", timeout=300), manifest=Manifest())
    await session.start()
    try:
        print(f"OpenAI Agents started sandbox {session._inner.sandbox_id}")
        result = await session.exec("echo $((6 * 7))")
        print(f"Shell printed: {result.stdout.decode().strip()}")
        await session.write(Path("notes/answer.txt"), io.BytesIO(b"written by the agent's sandbox"))
        print(f"File says: {(await session.read(Path('notes/answer.txt'))).read().decode()}")
    finally:
        await session.shutdown()
        print("Sandbox killed")


asyncio.run(main())
```

### NeMo Gym: `nemo-gym/main.py`

```python
# /// script
# requires-python = ">=3.13.14,<3.14"
# dependencies = ["nemo-gym[sandbox]==0.7.0", "e2b==2.52.1"]
# ///
# NeMo Gym's own E2B sandbox provider, unchanged. E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
# e2b 2.52.1 is the newest release NeMo Gym 0.7.0's transport hook accepts; 2.53.1 and later fail at create.
import asyncio
import logging

from nemo_gym.sandbox.providers.base import SandboxSpec
from nemo_gym.sandbox.providers.e2b import E2BProvider


async def main():
    for name in ("httpx", "nemo_gym"):
        logging.getLogger(name).setLevel(logging.WARNING)  # NeMo Gym's logging setup prints every request
    # The same settings NeMo Gym reads from its e2b.yaml config; the connection falls back to the E2B_* variables.
    provider = E2BProvider(create={"template": "base", "timeout_s": 300})
    handle = await provider.create(SandboxSpec(ttl_s=300))
    try:
        print(f"NeMo Gym started sandbox {handle.sandbox_id}")
        result = await provider.exec(handle, "echo $((6 * 7))", timeout_s=60)
        print(f"Shell printed: {result.stdout.strip()}")
        await provider.write_file(handle, "/home/user/reward.txt", "1.0")
        print(f"File says: {(await provider.read_file(handle, '/home/user/reward.txt')).decode()}")
    finally:
        await provider.close(handle)
        await provider.aclose()
        print("Sandbox killed")


asyncio.run(main())
```

## What you'll see

```text
Sandbox printed: 42
Eval status: success, accuracy 1.0
```

## How it works

- Set `E2B_API_KEY` to your BlinkVM sandbox key and `E2B_DOMAIN=blinkvm.dev`. Each framework's E2B integration then creates its sandboxes on BlinkVM, with the framework code unchanged.
- Inspect AI runs a task with `sandbox="e2b"` from `inspect-sandboxes` and the built-in `mockllm/model`. smolagents runs a `CodeAgent` with `executor_type="e2b"` and a scripted model. AG2 runs code through `E2BEnvironment` and `CodeAdapter`, what its `SandboxCodeTool` calls.
- The OpenAI Agents SDK's `E2BSandboxClient` makes the session a `SandboxAgent` works in, and NeMo Gym's `E2BProvider` is the provider its YAML config selects.
- Two version pins matter. `openai-agents[e2b]` pins `e2b` 2.31.0, which rejects a BlinkVM key before sending it, so that tab sets `E2B_VALIDATE_API_KEY=false`. NeMo Gym 0.7.0 works with `e2b` up to 2.52.1 and needs Python 3.13.14 or later, below 3.14.

## Next steps

- [Run your existing E2B code on BlinkVM by changing two settings](../from-e2b/)
- [Give a CrewAI, agno, pydantic-ai or smolagents agent a sandbox tool with the BlinkVM SDK](../../06-frameworks/python-agent-frameworks/)
- [Migrate from E2B](https://blinkvm.dev/docs/migrate/e2b/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Keep your framework's E2B integration and run it on BlinkVM" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/11-migrate/framework-e2b-integrations/inspect-ai
3. uv run main.py
4. Done when: each tab prints the result its sandbox step computed, such as `Agent answer from the sandbox: 3628810` for smolagents.
Then explain how inspect-ai/main.py works and how I would use it in my project.
```

</details>

<sub>Every recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
