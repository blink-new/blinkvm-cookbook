import { Sandbox } from "@blinkdotnew/blinkvm";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const ready = Promise.withResolvers<void>();
  const decoder = new TextDecoder();
  const shell = await sbx.pty.create({
    rows: 24,
    cols: 80,
    cwd: "/home/user",
    cmd: "stty -echo; printf 'Initial size: '; stty size; exec env PS1='' sh -i",
    timeoutMs: 30_000,
    onData(bytes) {
      const text = decoder.decode(bytes, { stream: true }).replaceAll("\r", "");
      process.stdout.write(text);
      if (text.includes("\n")) ready.resolve();
    },
  });

  // Wait for the shell to report the original size before changing it.
  await Promise.race([ready.promise, shell.wait()]);
  await sbx.pty.write(shell.pid, "printf 'Started in: '; pwd\n");
  await sbx.pty.write(shell.pid, "mkdir session && cd session\n");
  await sbx.pty.resize(shell.pid, { rows: 40, cols: 120 });
  await sbx.pty.write(shell.pid, "printf 'Now in: '; pwd\n");
  await sbx.pty.write(shell.pid, "printf 'New size: '; stty size\n");
  await sbx.pty.write(shell.pid, "exit\n");

  const result = await shell.wait();
  console.log(`Shell exited with code ${result.exitCode}`);
} finally {
  await sbx.kill();
}
