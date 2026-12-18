import { setTimeout as sleep } from "node:timers/promises";
import { Sandbox, SandboxError } from "@blinkdotnew/blinkvm";
import { checkPreview } from "./check.ts";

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

const sbx = await start("streamlit");
try {
  console.log(`Sandbox ${sbx.sandboxId} is ready`);
  await sbx.files.write("/home/user/app/app.py", `import streamlit as st

st.set_page_config(page_title="Bike rentals", layout="wide")
st.title("Bike rentals")
st.caption("North pier station  /  June 1–14  /  Sample data")
rides = [48, 56, 43, 68, 72, 105, 94, 62, 54, 73, 82, 89, 126, 118]
week = sum(rides[7:])
a, b, c = st.columns(3)
a.metric("Last 7 days", week, f"{week - sum(rides[:7]):+} vs previous week", border=True)
b.metric("Daily average", round(week / 7), border=True)
c.metric("Busiest day", f"June {rides.index(max(rides)) + 1}", border=True)
st.subheader("Rentals by day")
st.bar_chart({"June": list(range(1, 15)), "Rides": rides},
             x="June", y="Rides", color="#087F76", height=280)
`);

  let url: URL;
  try {
    url = new URL(await sbx.ports.previewUrl(8501));
  } catch {
    throw new Error("Could not create the preview link");
  }
  console.log(await checkPreview(url, start));
  console.log("Preview host:", url.host);
  if (process.stdout.isTTY) {
    console.log("Open within 60 seconds:", url.href);
    await sleep(60_000);
  }
} finally {
  await sbx.kill();
}
