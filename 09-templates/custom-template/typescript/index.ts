import { Sandbox, Template, waitForPort } from "@blinkdotnew/blinkvm";

const name = `status-${crypto.randomUUID()}`;
const template = Template()
  .fromImage("python:3.12-slim")
  .aptInstall(["jq"])
  .runCmd(`mkdir /site && jq -nc '{status:"ready",tool:"jq"}' > /site/status.json`)
  .startCommand("python -m http.server 8000 --directory /site", waitForPort(8000));

try {
  const start = performance.now();
  try {
    const build = await Template.build(template, name, { fetch, buildSize: "small-x64", timeoutMs: 360_000 });
    const elapsed = (performance.now() - start) / 1000;
    console.log(`Build sandbox ${build.buildSandboxId}`);
    console.log(`Template ${name} built in ${elapsed.toFixed(2)} s`);
  } catch (error) {
    // A failed build can leave its build sandbox behind.
    if (await Template.exists(name)) {
      const info = await Template.getInfo(name);
      if ("buildSandboxId" in info && typeof info.buildSandboxId === "string") {
        await Sandbox.kill(info.buildSandboxId);
      }
    }
    throw error;
  }

  const creating = performance.now();
  const sbx = await Sandbox.create(name, { timeoutMs: 5 * 60_000 });
  try {
    const seconds = (performance.now() - creating) / 1000;
    console.log(`Sandbox ${sbx.sandboxId} created in ${seconds.toFixed(2)} s`);
    const response = await sbx.ports.fetch(8000, "/status.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    console.log(`HTTP ${response.status} — ${(await response.text()).trim()}`);
  } finally {
    await sbx.kill();
  }
} finally {
  await Template.delete(name); // Drop this line to keep the template.
}
