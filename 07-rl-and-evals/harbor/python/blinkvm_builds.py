# Harbor's BlinkVM environment, plus a record of each template build it starts, taken from the build call's answer.
# main.py passes it to `harbor run --env blinkvm_builds:RecordingBlinkVMEnvironment` and reads the record afterwards.
import json
import os

import httpx
from harbor.environments.blinkvm import BlinkVMEnvironment


class RecordingBlinkVMEnvironment(BlinkVMEnvironment):
    def _client(self, timeout: float = 120) -> httpx.AsyncClient:
        client = super()._client(timeout)

        async def record(response: httpx.Response) -> None:
            request = response.request
            if request.method == "POST" and request.url.path.rstrip("/").endswith("/templates") and response.is_success:
                await response.aread()
                answer = response.json()
                build = {"name": json.loads(request.content)["name"], "buildSandboxId": answer.get("buildSandboxId")}
                with open(os.environ["HARBOR_BUILDS_FILE"], "a") as f:
                    f.write(json.dumps(build) + "\n")

        client.event_hooks["response"].append(record)
        return client
