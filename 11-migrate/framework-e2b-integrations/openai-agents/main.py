# /// script
# requires-python = ">=3.10"
# dependencies = ["openai-agents[e2b]==0.27.0"]
# ///
# The OpenAI Agents SDK's own E2B sandbox client, unchanged. E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
import asyncio
import io
import os
from pathlib import Path

# openai-agents[e2b] pins e2b 2.31.0, which rejects any key not shaped like an E2B key before sending it.
os.environ["E2B_VALIDATE_API_KEY"] = "false"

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
