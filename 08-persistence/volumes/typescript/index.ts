import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxClient, SandboxError } from "@blinkdotnew/blinkvm";

const client = new SandboxClient({ fetch });
const name = `vol-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
const path = "/data/checkpoint.txt";
const options = { volumeMounts: { "/data": name }, timeoutMs: 5 * 60_000 };

// Detaching the volume can finish a few seconds after the sandbox stops.
async function whenFree<T>(action: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + 60_000;
  while (true) {
    try {
      return await action();
    } catch (e) {
      if (!(e instanceof SandboxError) || e.status !== 409 ||
          e.code !== "volume_in_use" || Date.now() >= deadline) throw e;
      await sleep(5000);
    }
  }
}

async function deleteVolume() {
  await whenFree(() => client.volumes.delete(name));
  console.log(`Volume ${name} deleted`);
}

await client.volumes.create({ name, sizeGb: 1 });
try {
  const writer = await whenFree(() => Sandbox.create(options));
  try {
    console.log(`Writer sandbox ${writer.sandboxId}`);
    await writer.files.write(path, "epoch=12", { user: "root" });
    console.log("Wrote epoch=12");
  } finally {
    await writer.kill();
  }
  console.log("Writer deleted");

  const reader = await whenFree(() => Sandbox.create(options));
  try {
    console.log(`Reader sandbox ${reader.sandboxId}`);
    console.log(`Read ${path}: ${await reader.files.read(path, { user: "root" })}`);
  } finally {
    await reader.kill();
  }
} finally {
  await deleteVolume(); // Drop this line to keep the volume.
}
