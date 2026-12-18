# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

from blinkvm import Sandbox, SandboxError
from check import check_preview


def start(template):
    # The first start of a template can return 503 while it warms up.
    deadline = time.monotonic() + 75
    while True:
        try:
            return Sandbox.create(template, timeout=300)
        except SandboxError as error:
            if error.status != 503 or time.monotonic() >= deadline:
                raise
            time.sleep(3)


with start("expo") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    app = "/home/user/app/src/app"
    sbx.files.write(app + "/_layout.tsx", 'export { Slot as default } from "expo-router";')
    screen = Path(__file__).resolve().parents[1] / "screen.tsx"
    sbx.files.write(app + "/index.tsx", screen.read_bytes())

    try:
        url = urlsplit(sbx.ports.preview_url(8081))
    except Exception:
        raise RuntimeError("Could not create the preview link") from None
    print(check_preview(url, start))
    print("Preview host:", url.hostname)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
