import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox } from "@blinkdotnew/blinkvm";
import { checkPreview } from "./check.ts";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  await sbx.files.write("/home/user/site/index.html", await readFile("../index.html"));
  await sbx.commands.run("python3 -m http.server 3000 --directory /home/user/site", {
    background: true,
  });
  await sbx.commands.run("curl -fsS --retry 10 --retry-connrefused --retry-delay 1 localhost:3000 -o /dev/null");

  // Request the URL and its exact expiry together.
  let link;
  try {
    link = await sbx.native.ports.token(3000, { ttlSeconds: 60 });
  } catch {
    // Network errors can contain the full signed URL.
    throw new Error("Could not create the port 3000 preview");
  }
  const { host, url, expiresAt } = link;
  console.log(`Preview host: ${host}`);
  console.log(await checkPreview(url));
  console.log(`Link expires: ${expiresAt}`);

  if (process.argv.includes("--share")) {
    console.log(`Open this link within a minute: ${url}`);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
