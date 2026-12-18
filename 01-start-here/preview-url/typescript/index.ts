import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox } from "@blinkdotnew/blinkvm";

const sbx = await Sandbox.create({ timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  await sbx.files.write("/home/user/site/index.html", await readFile("../index.html"));
  await sbx.commands.run("python3 -m http.server 3000 --directory /home/user/site", {
    background: true,
  });
  await sbx.commands.run("curl -fsS --retry 10 --retry-connrefused --retry-delay 1 localhost:3000 -o /dev/null");

  // Request the URL and its exact expiry together.
  const { host, url, expiresAt } = await sbx.native.ports.token(3000, { ttlSeconds: 60 });
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  const heading = (await response.text()).match(/<h1>(.*?)<\/h1>/)?.[1];
  if (!response.ok || !heading) throw new Error(`Unexpected preview (HTTP ${response.status})`);
  console.log(`Preview host: ${host}`);
  console.log(`HTTP ${response.status} — ${heading}`);
  console.log(`Link expires: ${expiresAt}`);

  if (process.argv.includes("--share")) {
    console.log(`Open this link within a minute: ${url}`);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
