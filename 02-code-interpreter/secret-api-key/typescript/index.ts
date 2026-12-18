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
