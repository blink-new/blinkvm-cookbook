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


with start("vite-react") as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/app/src/App.tsx", '''import { useState } from "react";

const palettes = {
  "Coastal dusk": ["#152E47", "#28797D", "#9ED6CB", "#FFCD82", "#EE735B"],
  "Alpine lake": ["#123F3E", "#518779", "#C9D6AC", "#E3EAF0", "#87ABCF"],
};

export default function App() {
  const [dusk, setDusk] = useState(true);
  const name = dusk ? "Coastal dusk" : "Alpine lake";
  return <main style={{position:"fixed", inset:0, background:"#F7F5EF", display:"grid", placeItems:"center"}}>
    <section style={{width:"min(88vw, 880px)", textAlign:"left", color:"#152E47"}}>
      <strong style={{letterSpacing:3, fontSize:13}}>FIELD NOTES / PALETTES</strong>
      <h1 style={{font:"bold clamp(36px, 7vw, 80px) Georgia", margin:"14px 0 32px", color:"inherit"}}>{name}</h1>
      <div style={{display:"flex", borderRadius:20, overflow:"hidden"}}>
        {palettes[name].map(hex => <div key={hex} style={{flex:1, background:"white", textAlign:"center"}}>
          <div style={{height:"32vh", background:hex}} />
          <code style={{display:"block", padding:"18px 0", fontSize:"min(2.5vw, 16px)"}}>{hex}</code>
        </div>)}
      </div>
      <button style={{marginTop:32, background:"#152E47", color:"white", padding:"14px 24px",
        fontSize:16, border:0, borderRadius:32, cursor:"pointer"}} onClick={() => setDusk(!dusk)}>
        Next palette →
      </button>
    </section>
  </main>;
}''')

    url = urlsplit(sbx.ports.preview_url(5173))
    with start("playwright") as browser:
        print(f"Browser sandbox {browser.sandbox_id} is ready")
        browser.files.write("/tmp/check.py", '''import os
from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(os.environ["PREVIEW_URL"], timeout=60_000)
    heading = page.get_by_role("heading", level=1)
    expect(heading).to_have_text("Coastal dusk", timeout=15_000)
    before = heading.inner_text()
    page.get_by_role("button", name="Next palette").click()
    expect(heading).to_have_text("Alpine lake")
    print("Next palette:", before, "→", heading.inner_text())
    browser.close()
''')
        check = browser.commands.run(
            "python3 /tmp/check.py", envs={"PREVIEW_URL": url.geturl()}, timeout=100
        )
        print(check.stdout.strip())

    print("Preview host:", url.netloc)
    if sys.stdout.isatty():
        print("Open within 60 seconds:", url.geturl())
        time.sleep(60)
