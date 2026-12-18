import { readFileSync, writeFileSync } from "node:fs";
import { Sandbox } from "@blinkdotnew/blinkvm";

// sales.csv is made-up sample data: 36 months of online and in-store sales, in US dollars.
const csv = readFileSync(new URL("../sales.csv", import.meta.url), "utf8");
const analysis = `
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import pandas as pd

df = pd.read_csv("/home/user/sales.csv", parse_dates=["month"])
df["total"] = df["online"] + df["store"]
print(f"Read {len(df)} months, {df.month.min():%b %Y} to {df.month.max():%b %Y}")
yearly = df.groupby(df.month.dt.year)[["online", "total"]].sum()
for year, row in yearly.iterrows():
    print(f"{year}: \${row.total:,.0f} in sales, {row.online / row.total:.1%} online")
best = df.loc[df.total.idxmax()]
print(f"Best month: {best.month:%B %Y}, \${best.total:,.0f}")
crossover = df[df.online > df.store].month.min()
print(f"Online first beat stores in {crossover:%B %Y}")

fig, ax = plt.subplots(figsize=(10, 5), dpi=150)
ax.plot(df.month, df.store / 1000, color="#94a3b8", linewidth=2.5, label="In store")
ax.plot(df.month, df.online / 1000, color="#2563eb", linewidth=2.5, label="Online")
ax.axvline(crossover, color="#64748b", linestyle="--", linewidth=1)
ax.annotate(f"Online passes in-store, {crossover:%b %Y}", (crossover, 125), xytext=(8, 0),
            textcoords="offset points", color="#334155")
ax.set_title("Monthly sales by channel ($ thousands)", loc="left", fontsize=14)
ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %Y"))
ax.legend(frameon=False, loc="upper left")
ax.grid(axis="y", alpha=0.3)
ax.spines[["top", "right"]].set_visible(False)
fig.savefig("/home/user/sales.png", bbox_inches="tight")
`;

const sbx = await Sandbox.create("code-interpreter-v1", { timeoutMs: 5 * 60_000 });
console.log(`Sandbox ${sbx.sandboxId} is ready`);
try {
  await sbx.files.write("/home/user/sales.csv", csv);
  const run = await sbx.runCode(analysis, { timeoutMs: 60_000 });
  if (run.error) throw new Error(`${run.error.name}: ${run.error.value}\n${run.error.traceback}`);
  console.log(run.logs.stdout.join("").trim());

  const png = Buffer.from(await sbx.files.read("/home/user/sales.png", { format: "bytes" }));
  writeFileSync("sales.png", png);
  console.log(`Saved the chart to sales.png (${png.readUInt32BE(16)}x${png.readUInt32BE(20)} pixels)`);
} finally {
  await sbx.kill();
}
