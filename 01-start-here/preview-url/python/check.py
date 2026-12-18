import re

import httpx


def check_preview(url):
    try:
        response = httpx.get(url, timeout=15, follow_redirects=True)
        heading = re.search(r"<h1>(.*?)</h1>", response.text)
    except Exception:
        # Network errors can contain the full signed URL.
        raise RuntimeError("Could not fetch the port 3000 preview") from None
    if not response.is_success or not heading or heading[1] != "Hello from port 3000":
        raise RuntimeError(f"Unexpected preview (HTTP {response.status_code})")
    return f"HTTP {response.status_code} — {heading[1]}"
