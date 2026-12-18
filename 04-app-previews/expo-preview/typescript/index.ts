import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";

// The first start of a template can return 503 while it warms up.
async function start(template: string) {
  const deadline = Date.now() + 75_000;
  for (;;) {
    try {
      return await Sandbox.create(template, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!(error instanceof SandboxError && error.status === 503) || Date.now() >= deadline) throw error;
      await sleep(3000);
    }
  }
}

const sbx = await start("expo");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  const app = "/home/user/app/src/app";
  await sbx.files.write(app + "/_layout.tsx", 'export { Slot as default } from "expo-router";');
  await sbx.files.write(app + "/index.tsx", `import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

export default function Home() {
  const [glasses, setGlasses] = useState(5);
  // Enable the button once the browser has attached the press handler.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return <View style={{flex:1, backgroundColor:"#E9F2FE", alignItems:"center", justifyContent:"center"}}>
    <View style={{width:"90%", maxWidth:430, backgroundColor:"#112E52", borderRadius:32, padding:32, gap:22}}>
      <Text style={{color:"#A2C6EF", fontWeight:"700", letterSpacing:3}}>TODAY</Text>
      <Text style={{color:"white", fontWeight:"700", fontSize:40}}>Water tracker</Text>
      <Text style={{color:"#C7DDF6", fontSize:22}}>{glasses} of 8 glasses</Text>
      <View style={{flexDirection:"row", gap:8, height:128, marginVertical:10}}>
        {Array.from({length:8}, (_, i) => <View key={i} style={{
          flex:1, borderRadius:20, backgroundColor:i < glasses ? "#6CD9FD" : "#2C4A70"
        }} />)}
      </View>
      <Pressable accessibilityRole="button" disabled={!ready}
        onPress={() => setGlasses(glasses === 8 ? 0 : glasses + 1)}
        style={{backgroundColor:"#C9F8AC", padding:18, borderRadius:28}}>
        <Text style={{textAlign:"center", color:"#112E52", fontWeight:"700", fontSize:18}}>
          {glasses === 8 ? "Start over" : "Add a glass"}
        </Text>
      </Pressable>
    </View>
  </View>;
}`);

  let url: URL;
  const browser = await start("playwright");
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    await browser.files.write("/tmp/check.py", `import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    try:
        page.goto(os.environ["PREVIEW_URL"], timeout=90_000)
    except Exception:
        raise RuntimeError("Preview navigation failed") from None
    count = page.get_by_text("of 8 glasses")
    expect(count).to_have_text("5 of 8 glasses", timeout=15_000)
    before = count.inner_text()
    page.get_by_role("button", name="Add a glass", exact=True).click()
    expect(count).to_have_text("6 of 8 glasses")
    print("Add a glass:", before, "→", count.inner_text())
    browser.close()
`);
    url = new URL(await sbx.ports.previewUrl(8081));
    const check = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 150_000,
    });
    console.log(check.stdout.trim());
  } catch {
    // The command error can include the signed URL in its stderr.
    throw new Error("Chromium could not verify the water tracker");
  } finally {
    await browser.kill();
  }

  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
