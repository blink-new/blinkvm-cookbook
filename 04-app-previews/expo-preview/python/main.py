# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import re
import sys
import time
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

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
    sbx.files.write(app + "/index.tsx", '''import { useState } from "react";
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
}''')

    url = urlsplit(sbx.ports.preview_url(8081))
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        try:
            with urlopen(url.geturl(), timeout=20) as page:
                html = page.read().decode()
                title = re.search(">(Water tracker)<", html)
                if title and "expo-router/entry.bundle" in html:
                    break
        except (URLError, TimeoutError):
            pass
        time.sleep(2)
    else:
        raise RuntimeError("Metro did not serve the new screen")
    print("Expo served:", title.group(1))
    print("Preview host:", url.netloc)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
