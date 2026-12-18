# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import sys
import time
from urllib.parse import urlsplit

from blinkvm import Sandbox, SandboxError


def start(template):
    # The first start of a template can return 503 while it warms up.
    deadline = time.monotonic() + 75
    while True:
        try:
            return Sandbox.create(template, timeout=300)
        except SandboxError as error:
            if error.status != 503 or time.monotonic() >= deadline:
                raise
            time.sleep(3)


with start("expo") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    app = "/home/user/app/src/app"
    sbx.files.write(app + "/_layout.tsx", 'export { Slot as default } from "expo-router";')
    sbx.files.write(app + "/index.tsx", '''import { useEffect, useState } from "react";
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
}''')

    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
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
''')
        try:
            url = urlsplit(sbx.ports.preview_url(8081))
            check = browser.commands.run(
                "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=150
            )
        except Exception:
            # The command error can include the signed URL in its stderr.
            raise RuntimeError("Chromium could not verify the water tracker") from None
        print(check.stdout.strip())

    print("Preview host:", url.hostname)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
