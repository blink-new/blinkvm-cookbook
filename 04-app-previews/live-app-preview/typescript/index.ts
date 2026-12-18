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

const sbx = await start("vite-react");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/src/App.tsx", `import { useState } from "react";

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
}`);

  const url = new URL(await sbx.ports.previewUrl(5173));
  const browser = await start("playwright");
  try {
    console.log(`Browser sandbox ${browser.sandboxId} is ready`);
    await browser.files.write("/tmp/check.py", `import os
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
`);
    const check = await browser.commands.run("python3 /tmp/check.py", {
      envs: { PREVIEW_URL: url.href }, timeoutMs: 100_000,
    });
    console.log(check.stdout.trim());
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
