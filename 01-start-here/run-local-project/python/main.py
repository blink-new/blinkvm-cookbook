# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import sys
from pathlib import Path
from xml.etree import ElementTree

from blinkvm import SandboxClient

client = SandboxClient()
with client.create(ttl_seconds=300) as sbx:
    print(f"Sandbox {sbx.id} is ready")
    sbx.push("../project")
    install = sbx.exec("python3 -m pip install -q pytest==9.2.0")
    if install.exit_code:
        raise RuntimeError(install.stderr)

    tests = sbx.exec(
        "python3 -u -m pytest -v --junitxml=report.xml",
        cwd="/work",
        on_stdout=lambda chunk: print(chunk, end="", flush=True),
        on_stderr=lambda chunk: print(chunk, end="", file=sys.stderr, flush=True),
    )

    # Keep the report even if a test failed.
    report = Path("report.xml")
    report.write_bytes(sbx.files.read("/work/report.xml"))
    count = len(ElementTree.parse(report).findall(".//testcase"))
    print(f"Saved report.xml locally ({count} tests)")
    sys.exit(tests.exit_code)
