from pathlib import Path


def check_preview(url, start):
    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        script = Path(__file__).resolve().parents[1] / "browser.py"
        browser.files.write("/tmp/check.py", script.read_bytes())
        try:
            result = browser.commands.run(
                "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=60
            )
        except Exception:
            # The command error can include the signed URL in its stderr.
            raise RuntimeError("Chromium could not verify the rental dashboard") from None
        return result.stdout.strip()
