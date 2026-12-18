# Put on PYTHONPATH by tests/run.mjs. Records one JSON line per sandbox, template, snapshot, volume or secret a recipe
# creates, read from the create call's own answer, in COOKBOOK_TRACK_FILE. The runner then checks each one and deletes
# whatever the recipe left behind, by that id only. It wraps httpx, which the BlinkVM SDK and the REST recipes use.
#
# Only answers from the BlinkVM API host count (BLINK_SANDBOX_URL, default https://api.blinkvm.dev). A record says
# "created": true only when the answer proves the call made something new (a sandbox create, or HTTP 201); anything
# else is "created": false, which the runner checks but never deletes.
import json
import os
import re
import time
from urllib.parse import urlparse

_FILE = os.environ.get("COOKBOOK_TRACK_FILE")
_API_HOST = urlparse(os.environ.get("BLINK_SANDBOX_URL") or os.environ.get("BLINKVM_API_URL") or "https://api.blinkvm.dev").netloc
_started = [None]  # when the current create call began, so cost counts a slow create's time


def _record(kind, ident, created=False, build_sandbox_id=None):
    if not _FILE or not isinstance(ident, str) or not ident:
        return
    now = int(time.time() * 1000)
    line = {"kind": kind, "id": ident, "created": created, "pid": os.getpid(), "at": now, "started": _started[0] or now}
    if build_sandbox_id:
        line["buildSandboxId"] = build_sandbox_id
    try:
        with open(_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps(line) + "\n")
    except Exception:
        pass


def _record_answer(method, host, path, status, body):
    if method not in ("POST", "PUT") or host != _API_HOST or not isinstance(body, dict):
        return
    path = path.rstrip("/")
    is_new = status == 201

    def pick(*keys):
        for k in keys:
            v = body.get(k)
            if isinstance(v, str) and v:
                return v
        return None

    # The native API (/v1/...) and the compatible API (/sandboxes, /v2/sandboxes, /templates).
    if method == "POST" and (re.fullmatch(r"(/v[12])?/sandboxes", path) or re.fullmatch(r"/v1/sandboxes/[^/]+/fork", path)):
        _record("sandbox", pick("id", "sandboxId", "sandboxID", "sandbox_id"), True)
        for s in body.get("sandboxes") or []:
            if isinstance(s, dict):
                _record("sandbox", s.get("id") or s.get("sandboxId"), True)
    elif method == "POST" and re.fullmatch(r"/v1/sandboxes/[^/]+/snapshots?", path):
        _record("snapshot", pick("name", "snapshotId", "id"), is_new)
    elif method == "POST" and re.fullmatch(r"(/v[123])?/templates", path):
        # 202 means a build started: a new template or a rebuild. The runner proves which from its createdAt.
        _record("template", pick("name", "templateId", "templateID", "id"), is_new, pick("buildSandboxId"))
        _record("sandbox", pick("buildSandboxId"), True)
    elif method == "POST" and re.fullmatch(r"/v1/volumes", path):
        _record("volume", pick("name", "id", "volumeId"), is_new)  # volumes are deleted by name
    elif re.fullmatch(r"/v1/secrets(/[^/]+)?", path):
        _record("secret", pick("name", "id"), is_new)  # PUT overwrites an existing secret: 200, not 201


def _inspect(request, response):
    try:
        method = request.method.upper()
        if method not in ("POST", "PUT") or response.status_code >= 300:
            return
        if "json" not in response.headers.get("content-type", ""):
            return
        _record_answer(method, request.url.netloc.decode() if isinstance(request.url.netloc, bytes) else str(request.url.netloc),
                       request.url.path, response.status_code, json.loads(response.content))
    except Exception:
        pass


if _FILE:
    try:
        import httpx

        _send = httpx.Client.send
        _asend = httpx.AsyncClient.send

        def send(self, request, *args, **kwargs):
            started = int(time.time() * 1000)
            response = _send(self, request, *args, **kwargs)
            _started[0] = started
            if not kwargs.get("stream"):
                _inspect(request, response)
            return response

        async def asend(self, request, *args, **kwargs):
            started = int(time.time() * 1000)
            response = await _asend(self, request, *args, **kwargs)
            _started[0] = started
            if not kwargs.get("stream"):
                _inspect(request, response)
            return response

        httpx.Client.send = send
        httpx.AsyncClient.send = asend
    except Exception:
        pass
