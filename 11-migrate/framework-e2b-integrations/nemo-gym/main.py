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
