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
