# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time
from contextlib import ExitStack
from uuid import uuid4

from blinkvm import Sandbox, SandboxClient, SandboxError

client = SandboxClient()
name = f"vol-{uuid4().hex[:12]}"
path = "/data/checkpoint.txt"


def when_free(action):
    # Detaching the volume can finish a few seconds after the sandbox stops.
    deadline = time.monotonic() + 60
    while True:
        try:
            return action()
        except SandboxError as e:
            if e.status != 409 or "volume_in_use" not in f"{e.code} {e}" or time.monotonic() >= deadline:
                raise
            time.sleep(5)


def mount():
    return Sandbox.create(volume_mounts={"/data": name}, timeout=300)


def delete_volume():
    when_free(lambda: client.delete_volume(name))
    print(f"Volume {name} deleted")


with ExitStack() as cleanup:
    client.create_volume(name, size_gb=1)
    cleanup.callback(delete_volume)  # Drop this line to keep the volume.

    with when_free(mount) as writer:
        print(f"Writer sandbox {writer.sandbox_id}")
        writer.files.write(path, "epoch=12", user="root")
        print("Wrote epoch=12")
    print("Writer deleted")

    with when_free(mount) as reader:
        print(f"Reader sandbox {reader.sandbox_id}")
        print(f"Read {path}: {reader.files.read(path, user='root')}")
