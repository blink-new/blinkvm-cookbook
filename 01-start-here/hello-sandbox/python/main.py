# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time

from blinkvm import Sandbox

started = time.perf_counter()
# The sandbox deletes itself after 5 minutes, even if this program crashes first.
with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} started in {time.perf_counter() - started:.2f} s")
    result = sbx.commands.run("uname -srm && python3 --version")
    print(result.stdout.strip())

    sbx.files.write("/home/user/hello.txt", "Hello from BlinkVM")
    print(sbx.files.read("/home/user/hello.txt"))
print("Sandbox deleted")
