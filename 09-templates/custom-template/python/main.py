# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import time
from contextlib import ExitStack
from uuid import uuid4

from blinkvm import Sandbox, Template, wait_for_port

name = f"status-{uuid4()}"
template = (
    Template()
    .from_image("python:3.12-slim")
    .apt_install(["jq"])
    .run_cmd("""mkdir /site && jq -nc '{status:"ready",tool:"jq"}' > /site/status.json""")
    .start_command("python -m http.server 8000 --directory /site", wait_for_port(8000))
)

with ExitStack() as cleanup:
    cleanup.callback(Template.delete, name)  # Drop this line to keep the template.
    start = time.perf_counter()
    try:
        build = Template.build(template, name, build_size="small-x64", timeout=360)
    except Exception:
        # A failed build can leave its build sandbox behind.
        if Template.exists(name):
            builder = Template.get_info(name).get("buildSandboxId")
            if builder:
                Sandbox.kill(builder)
        raise
    elapsed = time.perf_counter() - start
    print(f"Build sandbox {build.build_sandbox_id}")
    print(f"Template {name} built in {elapsed:.2f} s")

    creating = time.perf_counter()
    with Sandbox.create(name, timeout=300) as sbx:
        print(f"Sandbox {sbx.sandbox_id} created in {time.perf_counter() - creating:.2f} s")
        response = sbx.ports.fetch(8000, "/status.json")
        response.raise_for_status()
        print(f"HTTP {response.status_code} — {response.text.strip()}")
