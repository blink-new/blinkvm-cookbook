# /// script
# requires-python = ">=3.10"
# dependencies = ["blinkvm==1.0.6"]
# ///
import struct
from pathlib import Path

from blinkvm import Sandbox

# sales.csv is made-up sample data: 36 months of online and in-store sales, in US dollars.
csv = (Path(__file__).parent.parent / "sales.csv").read_text()
analysis = """
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
import pandas as pd

df = pd.read_csv("/home/user/sales.csv", parse_dates=["month"])
df["total"] = df["online"] + df["store"]
print(f"Read {len(df)} months, {df.month.min():%b %Y} to {df.month.max():%b %Y}")
yearly = df.groupby(df.month.dt.year)[["online", "total"]].sum()
for year, row in yearly.iterrows():
    print(f"{year}: ${row.total:,.0f} in sales, {row.online / row.total:.1%} online")
best = df.loc[df.total.idxmax()]
print(f"Best month: {best.month:%B %Y}, ${best.total:,.0f}")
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
"""

with Sandbox.create("code-interpreter-v1", timeout=300) as sbx:
    print(f"Sandbox {sbx.sandbox_id} is ready")
    sbx.files.write("/home/user/sales.csv", csv)
    run = sbx.run_code(analysis, timeout=60)
    if run.error:
        raise SystemExit(f"{run.error.name}: {run.error.value}\n{run.error.traceback}")
    print("".join(run.logs.stdout).strip())

    png = sbx.files.read("/home/user/sales.png", format="bytes")
    Path("sales.png").write_bytes(png)
    width, height = struct.unpack(">II", png[16:24])
    print(f"Saved the chart to sales.png ({width}x{height} pixels)")
