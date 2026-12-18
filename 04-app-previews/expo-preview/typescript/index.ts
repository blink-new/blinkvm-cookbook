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
  await sbx.files.write(app + "/index.tsx", `import { useState } from "react";
import { Pressable, Text, View } from "react-native";

export default function Home() {
  const [glasses, setGlasses] = useState(5);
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
      <Pressable accessibilityRole="button" onPress={() => setGlasses(glasses === 8 ? 0 : glasses + 1)}
        style={{backgroundColor:"#C9F8AC", padding:18, borderRadius:28}}>
        <Text style={{textAlign:"center", color:"#112E52", fontWeight:"700", fontSize:18}}>
          {glasses === 8 ? "Start over" : "Add a glass"}
        </Text>
      </Pressable>
    </View>
  </View>;
}`);

  const url = new URL(await sbx.ports.previewUrl(8081));
  const deadline = Date.now() + 90_000;
  let title;
  while (!title && Date.now() < deadline) {
    const page = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const html = page?.ok ? await page.text() : "";
    if (html.includes("expo-router/entry.bundle")) title = html.match(/>(Water tracker)</)?.[1];
    if (!title) await sleep(2000);
  }
  if (!title) throw new Error("Metro did not serve the new screen");
  console.log("Expo served:", title);
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
