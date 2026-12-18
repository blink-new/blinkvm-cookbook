# Let an agent call an API with a key it can never read

Give a sandbox an API key as a secret rule: requests to the allowed host are authenticated on the way out, and code inside only ever sees a placeholder.

**Done when:** it prints that the sandbox read its own status (`running`) with no key, that sending the placeholder elsewhere got `HTTP 403`, and `the real key is not there`.

![What the recipe prints](assets/output.svg)

| Runs in | Sandbox cost per run | Languages | You need |
| --- | --- | --- | --- |
| about 2 s | under $0.001 | TypeScript, Python | a BlinkVM key |

## Run it

1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).

   ```sh
   export BLINK_SANDBOX_API_KEY=odr_sk_...
   ```

2. Run it:

   **TypeScript** (Node 22.18 or later)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/secret-api-key/typescript
   npm install && node index.ts
   ```

   **Python** (uv)

   ```sh
   git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git
   cd blinkvm-cookbook/02-code-interpreter/secret-api-key/python
   uv run main.py
   ```

   No uv? `pip install blinkvm==1.0.6 && python main.py`

## The code

### TypeScript: `typescript/index.ts`

```ts
import { Sandbox } from "@blinkdotnew/blinkvm";

// The API here is BlinkVM's own, so the recipe needs no other account: the sandbox reads its own status with your
// BlinkVM key. For GitHub, Stripe or your own API, change `value` and `hosts`.
const key = process.env.BLINK_SANDBOX_API_KEY!;
const sbx = await Sandbox.create({
  timeoutMs: 2 * 60_000,
  // The egress proxy on the sandbox's host adds `Authorization: Bearer <key>` to HTTPS requests to these hosts only.
  // The sandbox gets a placeholder in $BLINKVM_KEY instead of the key.
  secretRules: { BLINKVM_KEY: { value: key, hosts: ["api.blinkvm.dev"], header: "Authorization", prefix: "Bearer " } },
});
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const run = (cmd: string) => sbx.commands.run(cmd, { envs: { SANDBOX_ID: sbx.sandboxId } }).then((r) => r.stdout.trim());

  console.log(`Inside the sandbox, BLINKVM_KEY is a placeholder: ${(await run("echo $BLINKVM_KEY")).slice(0, 10)}...`);

  // Code in the sandbox sends no key at all (the API answers 401 without one); the proxy adds it on the way out.
  const status = await run(
    `curl -s https://api.blinkvm.dev/v1/sandboxes/$SANDBOX_ID | python3 -c 'import json,sys; print(json.load(sys.stdin)["status"])'`,
  );
  console.log(`The sandbox called the BlinkVM API with no key and read its own status: ${status}`);

  // Code that tries to send the placeholder anywhere else is stopped by the proxy.
  const code = await run(`curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $BLINKVM_KEY" https://example.com/`);
  console.log(`Sending the placeholder to example.com: HTTP ${code}`);

  // Every process's environment, read as root from inside the sandbox. If the key were there, the output would show
  // it (or [REDACTED], where the SDK masks a value it knows).
  const environ = await sbx.commands.run("cat /proc/[0-9]*/environ 2>/dev/null | tr '\\0' '\\n'", { user: "root" });
  const vars = environ.stdout.split("\n").filter(Boolean);
  const placeholderSeen = vars.some((v) => v.startsWith("BLINKVM_KEY=blink_sec_"));
  const leaked = environ.stdout.includes(key) || environ.stdout.includes("[REDACTED]");
  console.log(
    `Searched ${vars.length} environment variables of every process` +
      `${placeholderSeen ? ", the placeholder among them" : ""}: the real key is ${leaked ? "there" : "not there"}`,
  );
} finally {
  await sbx.kill();
}
```

### Python: `python/main.py`

```python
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
```

## What you'll see

```text
Sandbox h-a89d9e2ff1d1-c766080bbde28780 is ready
Inside the sandbox, BLINKVM_KEY is a placeholder: blink_sec_...
The sandbox called the BlinkVM API with no key and read its own status: running
Sending the placeholder to example.com: HTTP 403
Searched 50 environment variables of every process, the placeholder among them: the real key is not there
```

## How it works

- `secretRules` (Python: `secret_rules`) on `Sandbox.create` names each credential, its `value`, the `hosts` it may go to, and the `header` and `prefix` to send it in. The value stays in the host's memory and never enters the sandbox.
- The egress proxy on the sandbox's host adds the header to HTTPS requests for those hosts, so code needs no key at all. Inside, `$BLINKVM_KEY` holds a `blink_sec_` placeholder, and a request that carries it to any other host is refused with 403.
- `secrets` is the other option for a tool that must read the value itself: it is set in the environment, never returned by the API, and masked as `[REDACTED]` in command output.

## Next steps

- [Run untrusted AI code with no internet and a hard timeout](../untrusted-code/)
- [Let Claude or GPT run Python to answer questions and draw charts](../model-code-interpreter/)
- [API keys and their scopes](https://blinkvm.dev/docs/api-keys/)

<details>
<summary>Copy a prompt for your coding agent</summary>

```text
Run the BlinkVM cookbook recipe "Let an agent call an API with a key it can never read" and show me the result.
1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.
2. git clone --depth 1 https://github.com/blink-new/blinkvm-cookbook.git && cd blinkvm-cookbook/02-code-interpreter/secret-api-key/typescript
3. npm install && node index.ts
4. Done when: it prints that the sandbox read its own status (`running`) with no key, that sending the placeholder elsewhere got `HTTP 403`, and `the real key is not there`.
Then explain how typescript/index.ts works and how I would use it in my project.
```

</details>

<sub>This recipe runs against production BlinkVM on every pull request and push ([how we test](../../README.md#how-every-recipe-is-tested)). Last measured 2026-12-18.</sub>
