import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

const sbx = await Sandbox.create("code-interpreter-v1", {
  timeoutMs: 5 * 60_000,
  lifecycle: { onTimeout: "pause" },
});
const id = sbx.sandboxId;
console.log(`Sandbox ${id} is ready`);

async function cell(box: Sandbox, code: string, label: string) {
  const run = await box.runCode(code + "\nprint(os.getpid(), counter)");
  if (run.error) throw new Error(run.error.value);
  const [pid, counter] = run.logs.stdout.join("").trim().split(" ");
  console.log(`${label} (PID ${pid}): counter = ${counter}`);
  return pid;
}

try {
  const pid = await cell(sbx, "import os\ncounter = 40", "Before pause");
  const deadline = Date.now() + 120_000;
  while (true) {
    try {
      await sbx.pause();
      break;
    } catch (e) {
      // A slow save continues in the background. Retry on the same handle.
      if (!(e instanceof SandboxError) || e.status !== 503 ||
          e.code !== "pause_not_stored" || Date.now() >= deadline) throw e;
      await sleep(2000);
    }
  }
  const resumed = await Sandbox.connect(id, { timeoutMs: 5 * 60_000 });
  const next = await cell(resumed, "counter += 1", "After reconnect");
  if (next !== pid) throw new Error("Python process changed");

  await resumed.setTimeout(30_000);
  await sleep(30_000);
  const limit = Date.now() + 90_000;
  while ((await resumed.getInfo()).status !== "paused") {
    if (Date.now() >= limit) throw new Error("Timed out waiting for auto-pause");
    await sleep(2000);
  }
  console.log("After timeout: paused");
  const again = await Sandbox.connect(id, { timeoutMs: 5 * 60_000 });
  const last = await cell(again, "counter += 1", "After second reconnect");
  if (last !== pid) throw new Error("Python process changed");
} finally {
  await sbx.kill();
}
