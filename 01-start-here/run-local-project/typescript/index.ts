import { readFile, writeFile } from "node:fs/promises";
import { SandboxClient } from "@blinkdotnew/blinkvm";

const client = new SandboxClient();
const sbx = await client.create({ ttlSeconds: 300 });
console.log(`Sandbox ${sbx.id} is ready`);
try {
  await sbx.push("../project");
  const install = await sbx.exec("python3 -m pip install -q pytest==9.2.0");
  if (install.exitCode !== 0) throw new Error(install.stderr);

  const tests = await sbx.exec("python3 -u -m pytest -v --junitxml=report.xml", {
    cwd: "/work",
    onStdout: (chunk) => process.stdout.write(chunk),
    onStderr: (chunk) => process.stderr.write(chunk),
  });

  // Keep the report even if a test failed.
  await writeFile("report.xml", await sbx.files.read("/work/report.xml"));
  const xml = await readFile("report.xml", "utf8");
  const count = xml.match(/<testcase\b/g)?.length ?? 0;
  console.log(`Saved report.xml locally (${count} tests)`);
  process.exitCode = tests.exitCode;
} finally {
  await sbx.delete();
}
