# Put on PYTHONPATH by tests/run.mjs. Records one JSON line per sandbox, template, snapshot, volume or secret a recipe
# creates, read from the create call's own answer, in COOKBOOK_TRACK_FILE. The runner then checks each one and deletes
# whatever the recipe left behind, by that id only. It wraps httpx, which the BlinkVM SDK and the REST recipes use.
import json
import os
import re
import time

_FILE = os.environ.get("COOKBOOK_TRACK_FILE")


_started = [None]  # when the current create call began, so cost counts a slow create's time


def _record(kind, ident):
    if not _FILE or not isinstance(ident, str) or not ident:
        return
    now = int(time.time() * 1000)
    try:
        with open(_FILE, "a", encoding="utf-8") as f:
            f.write(json.dumps({"kind": kind, "id": ident, "pid": os.getpid(), "at": now, "started": _started[0] or now}) + "\n")
    except Exception:
        pass


def _record_answer(method, path, body):
    if method not in ("POST", "PUT") or not isinstance(body, dict):
        return
    path = path.rstrip("/")

    def pick(*keys):
        for k in keys:
            v = body.get(k)
            if isinstance(v, str) and v:
                return v
        return None

    if re.search(r"/sandboxes$", path) or re.search(r"/sandboxes/[^/]+/(fork|resume-fork|clone)$", path):
        _record("sandbox", pick("id", "sandboxId", "sandboxID", "sandbox_id"))
        for s in body.get("sandboxes") or []:
            if isinstance(s, dict):
                _record("sandbox", s.get("id") or s.get("sandboxId"))
    elif re.search(r"/sandboxes/[^/]+/snapshots?$", path):
        _record("snapshot", pick("name", "snapshotId", "id"))
    elif re.search(r"/templates(/[^/]+/builds?)?$", path):
        _record("template", pick("templateId", "templateID", "id", "name"))
        _record("sandbox", pick("buildSandboxId"))
    elif re.search(r"/volumes$", path):
        _record("volume", pick("name", "id", "volumeId"))  # volumes are deleted by name
    elif re.search(r"/secrets(/[^/]+)?$", path):
        _record("secret", pick("name", "id"))


def _inspect(request, response):
    try:
        method = request.method.upper()
        if method not in ("POST", "PUT") or response.status_code >= 300:
            return
        if "json" not in response.headers.get("content-type", ""):
            return
        if not getattr(response, "is_stream_consumed", True) and not hasattr(response, "_content"):
            return  # a streamed answer the caller has not read; creates are never streamed
        _record_answer(method, request.url.path, json.loads(response.content))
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
