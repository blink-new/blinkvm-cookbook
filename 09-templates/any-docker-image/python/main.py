# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time

from blinkvm import Sandbox

image = "ubuntu:24.04"
start = time.perf_counter()
with Sandbox.create(image=image, timeout=300) as sbx:
    seconds = time.perf_counter() - start
    print(f"Sandbox {sbx.sandbox_id} created from {image} in {seconds:.2f} s")

    release = sbx.commands.run('. /etc/os-release && echo "$PRETTY_NAME"')
    arch = sbx.commands.run("dpkg --print-architecture")
    print(release.stdout.strip())
    print(f"Architecture: {arch.stdout.strip()}")
