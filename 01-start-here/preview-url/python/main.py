# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6", "httpx==0.29.0"]
# ///
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from blinkvm import Sandbox

with Sandbox.create(timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/site/index.html", Path("../index.html").read_bytes())
    sbx.commands.run("python3 -m http.server 3000 --directory /home/user/site", background=True)
    sbx.commands.run("curl -fsS --retry 10 --retry-connrefused --retry-delay 1 localhost:3000 -o /dev/null")

    # Request the URL and its exact expiry together.
    try:
        link = httpx.post(
            f"https://api.blinkvm.dev/v1/sandboxes/{sbx.sandbox_id}/preview-urls",
            headers={"Authorization": f"Bearer {os.environ['BLINK_SANDBOX_API_KEY']}"},
            json={"port": 3000, "ttlSeconds": 60},
            timeout=15,
        ).raise_for_status().json()
        url = link["url"]
        response = httpx.get(url, timeout=15, follow_redirects=True)
        heading = re.search(r"<h1>(.*?)</h1>", response.text)
        host = urlsplit(url).hostname
    except Exception:
        # Network errors can contain the full signed URL.
        raise RuntimeError("Could not create or fetch the port 3000 preview") from None
    if not response.is_success or not heading or heading[1] != "Hello from port 3000":
        raise RuntimeError(f"Unexpected preview (HTTP {response.status_code})")
    print(f"Preview host: {host}")
    print(f"HTTP {response.status_code} — {heading[1]}")
    print(f"Link expires: {link['expiresAt']}")

    if "--share" in sys.argv:
        print(f"Open this link within a minute: {url}", flush=True)
        time.sleep(60)
