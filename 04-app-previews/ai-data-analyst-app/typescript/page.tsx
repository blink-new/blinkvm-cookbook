import report from "./report.json";

export default function Report() {
  return <main style={{ minHeight: "100vh", padding: "6vh 5vw", background: "#F3F5FA", color: "#192143" }}>
    <article style={{ maxWidth: 900, margin: "auto" }}>
      <strong style={{ color: "#414FC6", letterSpacing: 2, fontSize: 13 }}>SALES ANALYSIS / USD</strong>
      <h1 style={{ fontSize: "clamp(30px, 4vw, 44px)", margin: "12px 0" }}>{report.question}</h1>
      <p style={{ fontSize: 20, lineHeight: 1.5 }}>{report.answer}</p>
      <img src="/api/chart" alt={report.summary} style={{ width: "100%", borderRadius: 18, margin: "24px 0" }} />
      <a href="/api/chart" download="chart.png" style={{ float: "right", color: "#414FC6" }}>Download chart ↓</a>
      <details>
        <summary style={{ cursor: "pointer" }}>View Python</summary>
        <pre style={{ overflow: "auto", marginTop: 20 }}>{report.code}</pre>
      </details>
    </article>
  </main>;
}
