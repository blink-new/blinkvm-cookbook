import { readFile } from "node:fs/promises";
import type { Sandbox } from "@blinkdotnew/blinkvm";

export async function checkPreview(url: URL, start: (template: string) => Promise<Sandbox>) {
  const browser = await start("playwright");
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    const script = await readFile(new URL("../browser.py", import.meta.url));
    await browser.files.write("/tmp/check.py", script);
    const result = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 60_000,
    });
    return result.stdout.trim();
  } catch {
    // The command error can include the signed URL in its stderr.
    throw new Error("Chromium could not verify the rental dashboard");
  } finally {
    await browser.kill();
  }
}
