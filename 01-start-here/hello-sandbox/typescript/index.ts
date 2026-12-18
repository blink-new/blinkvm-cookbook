import { Sandbox } from "@blinkdotnew/blinkvm";

const started = Date.now();
// The sandbox deletes itself after 5 minutes, even if this program crashes first.
const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} started in ${((Date.now() - started) / 1000).toFixed(2)} s`);
try {
  const result = await sbx.commands.run("uname -srm && python3 --version");
  console.log(result.stdout.trim());

  await sbx.files.write("/home/user/hello.txt", "Hello from BlinkVM");
  console.log(await sbx.files.read("/home/user/hello.txt"));
} finally {
  await sbx.kill();
  console.log("Sandbox deleted");
}
