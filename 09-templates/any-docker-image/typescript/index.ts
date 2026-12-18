import { Sandbox } from "@blinkdotnew/blinkvm";

const image = "ubuntu:24.04";
const start = performance.now();
const sbx = await Sandbox.create({ image, timeoutMs: 5 * 60_000 });
try {
  const seconds = (performance.now() - start) / 1000;
  console.log(`Sandbox ${sbx.sandboxId} created from ${image} in ${seconds.toFixed(2)} s`);

  const release = await sbx.commands.run('. /etc/os-release && echo "$PRETTY_NAME"');
  const arch = await sbx.commands.run("dpkg --print-architecture");
  console.log(release.stdout.trim());
  console.log(`Architecture: ${arch.stdout.trim()}`);
} finally {
  await sbx.kill();
}
