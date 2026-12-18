# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "httpx==0.29.0"]
# ///
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from blinkvm import Sandbox
from check import check_preview

with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/site/index.html", Path("../index.html").read_bytes())
    sbx.commands.run("python3 -m http.server 3000 --directory /home/user/site", background=True)
    sbx.commands.run("curl -fsS --retry 10 --retry-connrefused --retry-delay 1 localhost:3000 -o /dev/null")

    try:
        # The SDK's ports.preview_url() returns just the URL; the API call below also returns its exact expiry.
        api = os.environ.get("BLINK_SANDBOX_URL", "https://api.blinkvm.dev").rstrip("/").removesuffix("/v1")
        key = os.environ.get("BLINK_SANDBOX_API_KEY") or os.environ["BLINKVM_API_KEY"]
        link = httpx.post(
            f"{api}/v1/sandboxes/{sbx.sandbox_id}/preview-urls",
            headers={"Authorization": f"Bearer {key}"},
            json={"port": 3000, "ttlSeconds": 60},
            timeout=15,
        ).raise_for_status().json()
        url = link["url"]
        host = urlsplit(url).hostname
    except Exception:
        # Network errors can contain the full signed URL.
        raise RuntimeError("Could not create the port 3000 preview") from None
    print(f"Preview host: {host}")
    print(check_preview(url))
    print(f"Link expires: {link['expiresAt']}")

    if "--share" in sys.argv:
        print(f"Open this link within a minute: {url}", flush=True)
        time.sleep(60)
