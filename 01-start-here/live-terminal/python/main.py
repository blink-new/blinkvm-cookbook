# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import sys
from threading import Event

from blinkvm import PtySize, Sandbox

ready = Event()


def on_data(chunk):
    sys.stdout.buffer.write(chunk.replace(b"\r", b""))
    sys.stdout.buffer.flush()
    if b"\n" in chunk:
        ready.set()


with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready", flush=True)
    shell = sbx.pty.create(
        PtySize(rows=24, cols=80),
        cwd="/home/user",
        cmd="stty -echo; printf 'Initial size: '; stty size; exec env PS1='' sh -i",
        timeout=30,
        on_data=on_data,
    )

    # Wait for the shell to report the original size before changing it.
    if not ready.wait(timeout=15):
        raise TimeoutError("The shell did not report its size")
    sbx.pty.write(shell.pid, "printf 'Started in: '; pwd\n")
    sbx.pty.write(shell.pid, "mkdir session && cd session\n")
    sbx.pty.resize(shell.pid, PtySize(rows=40, cols=120))
    sbx.pty.write(shell.pid, "printf 'Now in: '; pwd\n")
    sbx.pty.write(shell.pid, "printf 'New size: '; stty size\n")
    sbx.pty.write(shell.pid, "exit\n")

    result = shell.wait()
    print(f"Shell exited with code {result.exit_code}")
