// Unchanged E2B code. Only the environment differs: E2B_API_KEY holds a BlinkVM key and E2B_DOMAIN=blinkvm.dev.
import { Sandbox } from "@e2b/code-interpreter";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  const cmd = await sbx.commands.run('echo "Hello from $(uname -s)"');
  console.log(cmd.stdout.trim());

  await sbx.files.write("/home/user/notes.txt", "written with files.write");
  console.log(`File says: ${await sbx.files.read("/home/user/notes.txt")}`);

  await sbx.runCode("total = sum(range(101))");
  const exec = await sbx.runCode("total * 2");
  console.log(`runCode result: ${exec.text}`);
} finally {
  await sbx.kill();
  console.log("Sandbox killed");
}
