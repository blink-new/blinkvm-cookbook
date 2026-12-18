# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time

from blinkvm import Sandbox, SandboxError


def cell(box, code, label):
    run = box.run_code(code + "\nprint(os.getpid(), counter)")
    if run.error:
        raise RuntimeError(run.error.value)
    pid, counter = "".join(run.logs.stdout).split()
    print(f"{label} (PID {pid}): counter = {counter}")
    return pid


with Sandbox.create("code-interpreter-v1", timeout=300, lifecycle={"on_timeout": "pause"}) as sbx:
    sandbox_id = sbx.sandbox_id
    print(f"Sandbox {sandbox_id} is ready")
    pid = cell(sbx, "import os\ncounter = 40", "Before pause")
    deadline = time.monotonic() + 120
    while True:
        try:
            sbx.pause()
            break
        except SandboxError as e:
            # A slow save continues in the background. Retry on the same handle.
            if e.status != 503 or "pause_not_stored" not in f"{e.code} {e}" or time.monotonic() >= deadline:
                raise
            time.sleep(2)

    resumed = Sandbox.connect(sandbox_id, timeout=300)
    if cell(resumed, "counter += 1", "After reconnect") != pid:
        raise RuntimeError("Python process changed")

    resumed.set_timeout(30)
    time.sleep(30)
    limit = time.monotonic() + 90
    while resumed.get_info().status != "paused":
        if time.monotonic() >= limit:
            raise TimeoutError("Timed out waiting for auto-pause")
        time.sleep(2)
    print("After timeout: paused")
    again = Sandbox.connect(sandbox_id, timeout=300)
    if cell(again, "counter += 1", "After second reconnect") != pid:
        raise RuntimeError("Python process changed")
