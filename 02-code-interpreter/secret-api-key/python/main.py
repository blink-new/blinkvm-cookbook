# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import os

from blinkvm import Sandbox

# The API here is BlinkVM's own, so the recipe needs no other account: the sandbox reads its own status with your
# BlinkVM key. For GitHub, Stripe or your own API, change `value` and `hosts`.
key = os.environ["BLINK_SANDBOX_API_KEY"]
# The egress proxy on the sandbox's host adds `Authorization: Bearer <key>` to HTTPS requests to these hosts only.
# The sandbox gets a placeholder in $BLINKVM_KEY instead of the key.
rules = {"BLINKVM_KEY": {"value": key, "hosts": ["api.blinkvm.dev"], "header": "Authorization", "prefix": "Bearer "}}

with Sandbox.create(timeout=120, secret_rules=rules) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")

    def run(cmd: str) -> str:
        return sbx.commands.run(cmd, envs={"SANDBOX_ID": sbx.sandbox_id}).stdout.strip()

    print(f"Inside the sandbox, BLINKVM_KEY is a placeholder: {run('echo $BLINKVM_KEY')[:10]}...")

    # Code in the sandbox sends no key at all (the API answers 401 without one); the proxy adds it on the way out.
    status = run(
        "curl -s https://api.blinkvm.dev/v1/sandboxes/$SANDBOX_ID"
        """ | python3 -c 'import json,sys; print(json.load(sys.stdin)["status"])'"""
    )
    print(f"The sandbox called the BlinkVM API with no key and read its own status: {status}")

    # Code that tries to send the placeholder anywhere else is stopped by the proxy.
    code = run("""curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $BLINKVM_KEY" https://example.com/""")
    print(f"Sending the placeholder to example.com: HTTP {code}")

    # Every process's environment, read as root from inside the sandbox. If the key were there, the output would show
    # it (or [REDACTED], where the SDK masks a value it knows).
    environ = sbx.commands.run("cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n'", user="root").stdout
    variables = [v for v in environ.split("\n") if v]
    placeholder_seen = any(v.startswith("BLINKVM_KEY=blink_sec_") for v in variables)
    leaked = key in environ or "[REDACTED]" in environ
    print(
        f"Searched {len(variables)} environment variables of every process"
        f"{', the placeholder among them' if placeholder_seen else ''}: the real key is {'there' if leaked else 'not there'}"
    )
