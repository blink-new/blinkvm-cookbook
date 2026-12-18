// Result pictures for recipes without a screenshot: one 640×400 SVG per recipe, drawn from its recorded output.
//
// A recipe's `card` in recipe.json picks a `kind` (the picture) and fills it from captures:
//   from   one regex or a list, matched against assets/output.txt
//   code   optional [{ file, re }], matched against a file in the recipe folder (for values that live in the code,
//          such as a workflow's `runs-on` line)
// Capture groups become $1, $2 … ${10} … in every string of the card, in order. If any pattern misses, the card is
// not drawn and the build's rules fail, so a picture can never state something the run didn't print.
//
// Every card adapts to light and dark pages with `prefers-color-scheme` inside the SVG, and shares one frame: the
// section's accent square and name at the top, the picture in the middle, and the "real run" line at the bottom.
//
// Kinds and their fields (strings are templates):
//   stat      big (≤ 28 characters), lines[], printed[] (output lines in a code panel)
//   chat      answer, tool, calls[] (what the sandbox printed), notes[]: an agent's answer after a sandbox tool call
//   tests     title, agent, before {passed, failed}, after {passed, failed}, minus, plus: tests before and after, and the diff
//   trace     title, steps [{tool, arg}], result: an agent loop's tool calls
//   race      title, lanes [{label, note, passed, failed, kept}]: candidates, one kept
//   timeline  title, nodes [{label, value, sub}], gaps []: states along one line, with pauses between
//   branches  root {label, value}, snapshot, leaves [{label, value, from}]: forks of one snapshot
//   bars      title, items [{label, value, unit, note}], tone ("reward" colours 1 green and 0 red)
//   terminal  title, lines [{cmd | out | note}]
//   chips     title, chips [{label, value, caption}]
//   blocked   title, net [{host, error}], seconds, after, counted
//   flow      title, nodes [{label, value, sub, tone}], edges [], branch {edge, node}
//   rows      title, rows [{key, value, badge}], note, style ("stack" for image layers)
//   diff      file, lines [{op: " " | "-" | "+", text}], result
//   shared    title, left, right ({label, id, value, gone}), volume {id, path, value, note}
//   logs      label, rows [{code, count}], answer
//   env       settings [{name, value}], chips [], rows [{label, value}]
//   nest      title, outer, items [{name, image, prints, status}]

export const KINDS = ["stat", "chat", "tests", "trace", "race", "timeline", "branches", "bars", "terminal", "chips", "blocked", "flow", "rows", "diff", "shared", "logs", "env", "nest"];
export const BIG_MAX = 28;

const W = 640;
const H = 400;
const X0 = 36;
const X1 = W - 36;
const CW = X1 - X0; // content width
const TOP = 82; // body top without a headline
const TOP_H = 132; // body top under a headline
const BOT = 340; // body bottom, above the footer

const SANS = `-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif`;
const MONO = `ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;

// --- Captures ---------------------------------------------------------------------------------------------------

/**
 * The card's fields with every capture filled in, or null if a pattern doesn't match. `readFile(path)` reads a file in
 * the recipe folder for `code` captures (null if missing).
 */
export function cardData(spec, out, readFile = () => null) {
  if (!spec || !out) return null;
  const caps = [];
  for (const p of [].concat(spec.from ?? [])) {
    const m = out.match(new RegExp(p, "m"));
    if (!m) return null;
    caps.push(...m.slice(1));
  }
  for (const c of [].concat(spec.code ?? [])) {
    const text = readFile(c.file);
    const m = text?.match(new RegExp(c.re, "m"));
    if (!m) return null;
    caps.push(...m.slice(1));
  }
  const fill = (t) => t.replace(/\$\{(\d+)\}|\$(\d)/g, (_, a, b) => caps[Number(a ?? b) - 1] ?? "");
  const deep = (v) =>
    typeof v === "string" ? fill(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v;
  const { from, code, ...rest } = spec;
  const data = deep(rest);
  data.kind ??= "stat";
  // A stat card whose headline is a sentence (an agent's answer) is drawn as that answer, in an answer bubble.
  if (data.kind === "stat" && !spec.kind && ((data.big ?? "").length > BIG_MAX || /[.!?]$/.test(data.big ?? ""))) return { kind: "chat", answer: data.big, notes: data.lines ?? [], alt: data.alt };
  return data;
}

/** What the picture says, for screen readers. */
export const cardAlt = (d) => d.alt ?? [d.big ?? d.answer ?? d.title, ...(d.lines ?? d.notes ?? [])].filter(Boolean).map((x) => x.replace(/[.\s]+$/, "")).join(". ");

/** Problems with a filled card: an unknown kind, a missing description, a headline too long for a thumbnail. */
export function cardProblems(spec, d) {
  const out = [];
  if (spec.kind && !KINDS.includes(spec.kind)) out.push(`card.kind "${spec.kind}" is not one of ${KINDS.join(", ")}`);
  if (spec.kind && spec.kind !== "stat" && !spec.alt) out.push(`card needs "alt", a sentence saying what the ${spec.kind} picture shows`);
  for (const k of ["big", "title"]) if (spec.kind && d?.[k] && d[k].length > BIG_MAX) out.push(`card.${k} "${d[k]}" is ${d[k].length} characters; keep headlines to ${BIG_MAX}`);
  return out;
}

// --- Colour -----------------------------------------------------------------------------------------------------

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a, b, t) => toHex(hex(a).map((v, i) => v + (hex(b)[i] - v) * t));
const lum = (h) => {
  const [r, g, b] = hex(h).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** The accent moved toward black or white until it reads as text on `bg`. */
function readable(accent, bg, toward) {
  for (let t = 0; t <= 1; t += 0.05) {
    const c = mix(accent, toward, t);
    if (contrast(c, bg) >= 4.6) return c;
  }
  return toward;
}

function css(accent) {
  const L = { bg: "#ffffff", panel: "#f6f8fa", line: "#d1d9e0", ink: "#1f2328", ink2: "#4b5563", ink3: "#6b7280", ok: "#1a7f37", okbg: "#dafbe1", no: "#cf222e", nobg: "#ffebe9", warn: "#bf8700" };
  const D = { bg: "#161b22", panel: "#0d1117", line: "#30363d", ink: "#e6edf3", ink2: "#c0c8d2", ink3: "#8b949e", ok: "#3fb950", okbg: mix("#2ea043", "#161b22", 0.8), no: "#f85149", nobg: mix("#f85149", "#161b22", 0.82), warn: "#d29922" };
  const vars = (p, bg, toward, tint) =>
    `--bg:${p.bg};--panel:${p.panel};--line:${p.line};--ink:${p.ink};--ink2:${p.ink2};--ink3:${p.ink3};--ok:${p.ok};--okbg:${p.okbg};--no:${p.no};--nobg:${p.nobg};--warn:${p.warn};--mark:${accent};--acc:${readable(accent, bg, toward)};--accbg:${mix(accent, bg, tint)};--okt:${readable(p.ok, p.okbg, toward)};--not:${readable(p.no, p.nobg, toward)}`;
  return [
    `svg{${vars(L, L.bg, "#000000", 0.88)}}`,
    `@media (prefers-color-scheme:dark){svg{${vars(D, D.bg, "#ffffff", 0.8)}}}`,
    `text{font-family:${SANS};fill:var(--ink)}`,
    `.m{font-family:${MONO}}`,
    ".i2{fill:var(--ink2)}.i3{fill:var(--ink3)}.ac{fill:var(--acc)}.ok{fill:var(--ok)}.no{fill:var(--no)}.okt{fill:var(--okt)}.not{fill:var(--not)}.bgf{fill:var(--bg)}",
    ".card{fill:var(--bg);stroke:var(--line)}.pn{fill:var(--panel);stroke:var(--line)}.pf{fill:var(--panel)}",
    ".okb{fill:var(--okbg)}.nob{fill:var(--nobg)}.acb{fill:var(--accbg)}.acbs{fill:var(--accbg);stroke:var(--mark)}",
    ".mk{fill:var(--mark)}.wm{fill:var(--warn)}.okm{fill:var(--ok)}.nom{fill:var(--no)}.i3m{fill:var(--ink3)}.lnf{fill:var(--line)}",
    ".kn{stroke:var(--bg);fill:none}.ln{stroke:var(--line);fill:none}.ed{stroke:var(--ink3);fill:none}.eda{stroke:var(--mark);fill:none}.edn{stroke:var(--no);fill:none}",
  ].join("\n    ");
}

// --- Text -------------------------------------------------------------------------------------------------------

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n1 = (v) => Math.round(v * 10) / 10;
// Average glyph widths in ems, a little generous so text never overruns on wider fallback fonts.
const EM = { 400: 0.56, 500: 0.58, 600: 0.6, 700: 0.62, mono: 0.61, caps: 0.78 };
const em = (o) => (o.mono ? EM.mono : o.caps ? EM.caps : EM[o.w ?? 400]);
const textW = (s, o) => [...String(s)].length * o.size * em(o);

/** Shortens text to fit `max` pixels, with an ellipsis. */
function clip(s, max, o) {
  s = String(s);
  if (textW(s, o) <= max) return s;
  const n = Math.max(1, Math.floor(max / (o.size * em(o))) - 1);
  return `${[...s].slice(0, n).join("").trimEnd()}…`;
}
/** The largest size from `size` down to `min` at which the text fits `max` pixels. */
function fit(s, max, o, min) {
  let size = o.size;
  while (size > min && textW(s, { ...o, size }) > max) size -= 1;
  return size;
}
/** Breaks text into at most `lines` lines of `max` pixels: on spaces, or for code before a dot or after a comma. */
function wrap(s, max, o, lines = 2) {
  const cols = Math.max(4, Math.floor(max / (o.size * em(o))));
  const out = [];
  let rest = String(s);
  while (rest.length > cols && out.length < lines - 1) {
    const head = rest.slice(0, cols + 1);
    let cut = Math.max(head.lastIndexOf(" "), o.mono ? Math.max(head.lastIndexOf(","), head.lastIndexOf(".") - 1) : -1);
    if (cut < cols * 0.4) cut = cols - 1;
    out.push(rest.slice(0, cut + 1).trimEnd());
    rest = rest.slice(cut + 1).trimStart();
  }
  out.push(clip(rest, max, o));
  return out;
}

function txt(x, y, s, o = {}) {
  const a = [`x="${n1(x)}"`, `y="${n1(y)}"`];
  const cls = [o.mono ? "m" : "", o.cls ?? ""].filter(Boolean).join(" ");
  if (cls) a.push(`class="${cls}"`);
  a.push(`font-size="${o.size ?? 20}"`);
  if (o.w && o.w !== 400) a.push(`font-weight="${o.w}"`);
  if (o.anchor) a.push(`text-anchor="${o.anchor}"`);
  if (o.caps) a.push(`letter-spacing="0.08em"`);
  return `<text ${a.join(" ")} xml:space="preserve">${esc(o.caps ? String(s).toUpperCase() : s)}</text>`;
}
const caps = (x, y, s, cls = "i3", size = 13, anchor) => txt(x, y, s, { size, w: 700, caps: true, cls, anchor });
const rect = (x, y, w, h, rx, cls, extra = "") => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${rx}" class="${cls}"${extra ? ` ${extra}` : ""}/>`;
const line = (x1, y1, x2, y2, cls = "ed", width = 2, extra = "") => `<path d="M${n1(x1)} ${n1(y1)} L${n1(x2)} ${n1(y2)}" class="${cls}" stroke-width="${width}" stroke-linecap="round"${extra ? ` ${extra}` : ""}/>`;
const arrowHead = (x, y, cls = "ed", dir = 0) => {
  const r = (dir * Math.PI) / 180;
  const p = (dx, dy) => `${n1(x + dx * Math.cos(r) - dy * Math.sin(r))} ${n1(y + dx * Math.sin(r) + dy * Math.cos(r))}`;
  return `<path d="M${p(-8, -6)} L${p(0, 0)} L${p(-8, 6)}" class="${cls}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
};
const arrow = (x1, y, x2, cls = "ed") => line(x1, y, x2 - 1, y, cls) + arrowHead(x2, y, cls);

function check(cx, cy, r = 11, cls = "okm") {
  const s = r / 11;
  return `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${r}" class="${cls}"/><path d="M${n1(cx - 5 * s)} ${n1(cy)} l${n1(3.5 * s)} ${n1(3.5 * s)} l${n1(6.5 * s)} ${n1(-7 * s)}" class="kn" stroke-width="${n1(2.4 * s)}" stroke-linecap="round" stroke-linejoin="round"/>`;
}
function cross(cx, cy, r = 11, cls = "nom") {
  const d = r * 0.4;
  return `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${r}" class="${cls}"/><path d="M${n1(cx - d)} ${n1(cy - d)} L${n1(cx + d)} ${n1(cy + d)} M${n1(cx + d)} ${n1(cy - d)} L${n1(cx - d)} ${n1(cy + d)}" class="kn" stroke-width="${n1(r / 4.5)}" stroke-linecap="round"/>`;
}
/** A rounded label: text in a tinted capsule. `tone` is ok, no or acc. Returns [svg, width]. */
function pill(x, y, s, tone = "ok", o = {}) {
  const size = o.size ?? 14;
  const w = textW(s, { size, w: 700, mono: o.mono }) + 22;
  const left = o.anchor === "end" ? x - w : x;
  const [bg, fg] = { ok: ["okb", "okt"], no: ["nob", "not"], acc: ["acb", "ac"], dim: ["pf", "i3"] }[tone];
  return [rect(left, y, w, size + 14, (size + 14) / 2, bg) + txt(left + w / 2, y + size + 3.5, s, { size, w: 700, cls: fg, anchor: "middle", mono: o.mono }), w];
}
function headline(s) {
  if (!s) return "";
  return txt(X0, 108, s, { size: fit(s, CW, { size: 36, w: 700 }, 24), w: 700 });
}
const num = (v) => Number(String(v).replace(/[^\d.-]/g, "")) || 0;

// --- Frame ------------------------------------------------------------------------------------------------------

/** One card: its section, its picture, and the line that says the values come from a real run. */
export function renderCard(d, { section, accent, footer }) {
  const draw = KIND[d.kind] ?? KIND.stat;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(cardAlt(d))}">
  <style>
    ${css(accent)}
  </style>
  ${rect(1, 1, W - 2, H - 2, 18, "card", 'stroke-width="2"')}
  ${rect(X0, 37, 12, 12, 3, "mk")}
  ${caps(X0 + 22, 48, section, "ac", 14)}
  ${draw(d)}
  <circle cx="${X0 + 8}" cy="368" r="8" class="eda" stroke-width="2"/><path d="M${X0 + 4.5} 368 l2.5 2.5 l4.5 -5" class="eda" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  ${txt(X0 + 24, 373, footer, { size: 15, cls: "i3" })}
</svg>
`;
}

// --- Kinds ------------------------------------------------------------------------------------------------------

const KIND = {
  stat(d) {
    const printed = d.printed ?? [];
    const lines = d.lines ?? [];
    const out = [];
    if (!printed.length) {
      const size = fit(d.big, CW, { size: 64, w: 700 }, 36);
      out.push(txt(X0, 176, d.big, { size, w: 700 }));
      lines.slice(0, 2).forEach((l, i) => out.push(txt(X0, 226 + i * 36, clip(l, CW, { size: 23 }), { size: 23, cls: "i2" })));
      return out.join("\n  ");
    }
    out.push(txt(X0, 132, d.big, { size: fit(d.big, CW, { size: 56, w: 700 }, 32), w: 700 }));
    if (lines[0]) out.push(txt(X0, 170, clip(lines[0], CW, { size: 21 }), { size: 21, cls: "i2" }));
    const top = lines[0] ? 190 : 160;
    const rows = printed.slice(0, Math.floor((BOT - top - 20) / 32));
    out.push(rect(X0, top, CW, rows.length * 32 + 22, 12, "pn"));
    rows.forEach((l, i) => out.push(txt(X0 + 20, top + 38 + i * 32, clip(l, CW - 40, { size: 20, mono: true }), { size: 20, mono: true })));
    return out.join("\n  ");
  },

  chat(d) {
    const out = [];
    const calls = d.calls ?? [];
    const notes = d.notes ?? [];
    let y = TOP;
    if (calls.length || d.tool) {
      const h = 46 + calls.length * 32;
      out.push(rect(X0, y, CW, h, 12, "pn"));
      out.push(caps(X0 + 18, y + 28, d.tool ?? "Sandbox tool call"));
      calls.forEach((c, i) => {
        out.push(txt(X0 + 18, y + 60 + i * 32, "→", { size: 20, cls: "ac", w: 700 }));
        out.push(txt(X0 + 44, y + 60 + i * 32, clip(c, CW - 64, { size: 20, mono: true }), { size: 20, mono: true }));
      });
      y += h + 20;
    } else {
      notes.forEach((n, i) => out.push(txt(X0, y + 22 + i * 30, clip(n, CW, { size: 19 }), { size: 19, cls: "i2" })));
      y += notes.length * 30 + 22;
    }
    const size = fit(d.answer, CW * 2.6, { size: 30, w: 600 }, 22);
    const lines = wrap(d.answer, CW - 40, { size, w: 600 }, 3);
    const h = lines.length * size * 1.3 + 50;
    out.push(rect(X0, y, CW, h, 16, "acb"));
    out.push(caps(X0 + 20, y + 28, "Agent", "ac"));
    lines.forEach((l, i) => out.push(txt(X0 + 20, y + 38 + (i + 1) * size * 1.3 - size * 0.3, l, { size, w: 600 })));
    return out.join("\n  ");
  },

  tests(d) {
    const out = [headline(d.title)];
    const block = (x, label, t) => {
      const p = num(t.passed);
      const f = num(t.failed);
      out.push(caps(x, 156, label));
      for (let i = 0; i < p + f; i++) out.push(i < p ? check(x + 14 + i * 32, 184, 13) : cross(x + 14 + i * 32, 184, 13));
      out.push(txt(x, 230, `${p} of ${p + f} pass`, { size: 22, w: 600, cls: f ? "no" : "ok" }));
    };
    block(X0, "Before", d.before);
    block(430, "After", d.after);
    const [chip, cw] = pill(0, 0, d.agent, "acc", { mono: true, size: 16 });
    const cx = (X0 + 150 + 410) / 2 - cw / 2;
    out.push(line(X0 + 150, 186, cx - 8, 186, "ed") + `<g transform="translate(${n1(cx)} ${172})">${chip}</g>` + arrow(cx + cw + 8, 186, 410));
    // The changed line, before and after: what the agent wrote.
    const o = { size: 18, mono: true };
    const minus = wrap(d.minus, CW - 56, o, 1);
    const plus = wrap(d.plus, CW - 56, o, 2);
    const top = 254;
    out.push(rect(X0, top, CW, 18 + (minus.length + plus.length) * 26, 10, "pn"));
    let y = top + 9;
    for (const [op, ls] of [["-", minus], ["+", plus]]) {
      out.push(rect(X0 + 1, y, CW - 2, ls.length * 26, 0, op === "-" ? "nob" : "okb"));
      ls.forEach((l, i) => {
        if (i === 0) out.push(txt(X0 + 14, y + 19, op, { ...o, cls: op === "-" ? "not" : "okt", w: 700 }));
        out.push(txt(X0 + 38, y + 19 + i * 26, l, o));
      });
      y += ls.length * 26;
    }
    return out.join("\n  ");
  },

  trace(d) {
    const out = [headline(d.title)];
    const steps = d.steps ?? [];
    const step = Math.min(36, (290 - TOP_H) / steps.length);
    const y0 = TOP_H + 14;
    out.push(line(X0 + 14, y0, X0 + 14, y0 + steps.length * step, "ln", 2));
    steps.forEach((s, i) => {
      const y = y0 + i * step;
      out.push(`<circle cx="${X0 + 14}" cy="${n1(y)}" r="14" class="mk"/>`);
      out.push(txt(X0 + 14, y + 5, String(i + 1), { size: 14, w: 700, cls: "bgf", anchor: "middle" }));
      out.push(txt(X0 + 42, y + 7, s.tool, { size: 20, mono: true, w: 600, cls: "ac" }));
      const tw = textW(s.tool, { size: 20, mono: true }) + 14;
      out.push(txt(X0 + 42 + tw, y + 7, clip(s.arg, CW - 56 - tw, { size: 20, mono: true }), { size: 20, mono: true, cls: "i2" }));
    });
    const y = y0 + steps.length * step + 12;
    out.push(rect(X0, y - 4, CW, 44, 22, "okb"));
    out.push(check(X0 + 22, y + 18, 12));
    out.push(txt(X0 + 44, y + 25, clip(d.result, CW - 60, { size: 21, w: 600 }), { size: 21, w: 600, cls: "okt" }));
    return out.join("\n  ");
  },

  race(d) {
    const out = [headline(d.title)];
    const lanes = d.lanes ?? [];
    const lh = Math.min(68, (BOT - TOP_H + 4) / lanes.length);
    lanes.forEach((l, i) => {
      const y = TOP_H + i * lh;
      const kept = /^(kept|true|yes)$/i.test(l.kept);
      const p = num(l.passed);
      const f = num(l.failed);
      if (kept) out.push(rect(X0 - 12, y - 6, CW + 24, lh - 4, 12, "acbs", 'stroke-width="1.5"'));
      const [pl, pw] = pill(X1, y, kept ? `${p} of ${p + f} · kept` : `${p} of ${p + f} · rejected`, kept ? "ok" : "no", { anchor: "end", size: 14 });
      out.push(pl);
      out.push(txt(X0, y + 21, l.label, { size: 19, w: 700 }));
      const lw = textW(l.label, { size: 19, w: 700 }) + 12;
      out.push(txt(X0 + lw, y + 21, clip(l.note, CW - lw - pw - 14, { size: 17 }), { size: 17, cls: "i2" }));
      out.push(rect(X0, y + 36, CW, 12, 6, "pf"));
      out.push(rect(X0, y + 36, Math.max(12, (CW * p) / Math.max(1, p + f)), 12, 6, kept ? "mk" : "nom"));
    });
    return out.join("\n  ");
  },

  timeline(d) {
    const out = [headline(d.title)];
    const nodes = d.nodes ?? [];
    const gaps = d.gaps ?? [];
    const y = 222;
    const xs = nodes.map((_, i) => X0 + 60 + (i * (CW - 120)) / Math.max(1, nodes.length - 1));
    xs.slice(1).forEach((x, i) => {
      const a = xs[i];
      out.push(line(a + 16, y, x - 16, y, "ed", 2.5, 'stroke-dasharray="2 7"'));
      if (gaps[i]) {
        const s = gaps[i];
        const w = textW(s, { size: 15, w: 600 }) + 44;
        const mid = (a + x) / 2;
        out.push(rect(mid - w / 2, y - 16, w, 32, 16, "pn"));
        out.push(rect(mid - w / 2 + 14, y - 6, 3.5, 12, 1, "i3m") + rect(mid - w / 2 + 20, y - 6, 3.5, 12, 1, "i3m"));
        out.push(txt(mid - w / 2 + 32, y + 5, s, { size: 15, w: 600, cls: "i2" }));
      }
    });
    nodes.forEach((nd, i) => {
      const x = xs[i];
      out.push(`<circle cx="${n1(x)}" cy="${y}" r="14" class="mk"/>`);
      out.push(`<circle cx="${n1(x)}" cy="${y}" r="5" class="bgf"/>`);
      out.push(caps(x, y - 34, nd.label, "i3", 13, "middle"));
      out.push(txt(x, y + 50, nd.value, { size: fit(nd.value, 170, { size: 26, w: 600, mono: true }, 18), w: 600, mono: true, anchor: "middle" }));
      if (nd.sub) out.push(txt(x, y + 78, nd.sub, { size: 17, cls: "i3", anchor: "middle", mono: true }));
    });
    return out.join("\n  ");
  },

  branches(d) {
    const out = [];
    const leaves = d.leaves ?? [];
    const ly = (i) => TOP + 20 + (i * (BOT - TOP - 40)) / Math.max(1, leaves.length - 1);
    const root = { x: X0, y: (TOP + BOT) / 2 - 34, w: 150, h: 68 };
    const snap = { x: 262, y: root.y + root.h / 2 };
    const lx = 372;
    const swatch = { blue: "#3b82f6", green: "#22c55e", red: "#ef4444", orange: "#f97316", purple: "#a855f7", yellow: "#eab308" };
    const curve = (x1, y1, x2, y2, cls) => `<path d="M${n1(x1)} ${n1(y1)} C${n1((x1 + x2) / 2)} ${n1(y1)} ${n1((x1 + x2) / 2)} ${n1(y2)} ${n1(x2)} ${n1(y2)}" class="${cls}" stroke-width="2.5"/>`;
    out.push(line(root.x + root.w, snap.y, snap.x - 14, snap.y, "eda", 2.5));
    leaves.forEach((l, i) => {
      const y = ly(i);
      out.push(l.from === "source" ? curve(root.x + root.w / 2, root.y, lx, y, "ed") : curve(snap.x + 14, snap.y, lx, y, "eda"));
    });
    out.push(rect(root.x, root.y, root.w, root.h, 12, "pn"));
    out.push(caps(root.x + 16, root.y + 26, d.root.label));
    out.push(txt(root.x + 16, root.y + 54, d.root.value, { size: 22, w: 600, mono: true }));
    out.push(`<path d="M${snap.x} ${snap.y - 15} L${snap.x + 15} ${snap.y} L${snap.x} ${snap.y + 15} L${snap.x - 15} ${snap.y} Z" class="mk"/>`);
    out.push(caps(snap.x, snap.y + 40, "Snapshot", "ac", 13, "middle"));
    if (d.snapshot) out.push(txt(snap.x, snap.y + 60, clip(d.snapshot, 120, { size: 14, mono: true }), { size: 14, mono: true, cls: "i3", anchor: "middle" }));
    leaves.forEach((l, i) => {
      const y = ly(i);
      const src = l.from === "source";
      out.push(rect(lx, y - 25, X1 - lx, 50, 12, src ? "pn" : "acbs", 'stroke-width="1.5"'));
      out.push(caps(lx + 16, y + 5, l.label, src ? "i3" : "ac"));
      const c = swatch[l.value];
      const vx = lx + 128;
      if (c) out.push(`<circle cx="${vx + 9}" cy="${y}" r="9" fill="${c}"/>`);
      out.push(txt(vx + (c ? 26 : 0), y + 8, l.value, { size: 22, w: 600, mono: true }));
    });
    return out.join("\n  ");
  },

  bars(d) {
    const out = [headline(d.title)];
    const items = d.items ?? [];
    const max = Math.max(...items.map((i) => num(i.value)), 1e-9);
    const rh = Math.min(items.length > 3 ? 42 : 56, (BOT - TOP_H) / items.length);
    const labelW = Math.max(...items.map((i) => textW(i.label, { size: 20, w: 500 }))) + 18;
    const valW = Math.max(...items.map((i) => textW(`${i.value}${i.unit ? ` ${i.unit}` : ""}`, { size: 20, mono: true, w: 600 }))) + 14;
    const bx = X0 + labelW;
    const bw = X1 - valW - bx;
    items.forEach((it, i) => {
      const y = TOP_H + 8 + i * rh;
      const v = num(it.value);
      const tone = d.tone === "reward" ? (v >= max ? "okm" : v <= 0 ? "nom" : "wm") : "mk";
      out.push(txt(X0, y + 19, it.label, { size: 20, w: 500, cls: "i2" }));
      out.push(rect(bx, y + 4, bw, 20, 6, "pf"));
      out.push(rect(bx, y + 4, Math.max(6, (bw * v) / max), 20, 6, tone));
      if (it.note) out.push(txt(bx + 16, y + 19, it.note, { size: 15, w: 600, cls: "not" }));
      out.push(txt(X1, y + 21, `${it.value}${it.unit ? ` ${it.unit}` : ""}`, { size: 20, w: 600, mono: true, anchor: "end" }));
    });
    return out.join("\n  ");
  },

  terminal(d) {
    const out = [];
    const lines = d.lines ?? [];
    const top = TOP - 4;
    out.push(rect(X0, top, CW, BOT - top, 14, "pn"));
    out.push(line(X0, top + 38, X1, top + 38, "ln", 1.5));
    ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => out.push(`<circle cx="${X0 + 22 + i * 20}" cy="${top + 19}" r="6.5" fill="${c}"/>`));
    if (d.title) out.push(txt(W / 2, top + 25, d.title, { size: 15, mono: true, cls: "i3", anchor: "middle" }));
    const lh = Math.min(30, (BOT - top - 60) / lines.length);
    lines.forEach((l, i) => {
      const y = top + 70 + i * lh;
      const o = { size: 20, mono: true };
      if (l.cmd != null) out.push(txt(X0 + 22, y, "$", { ...o, cls: "ac", w: 700 }) + txt(X0 + 46, y, clip(l.cmd, CW - 70, o), { ...o, w: 600 }));
      else if (l.note != null) out.push(txt(X0 + 22, y, clip(`# ${l.note}`, CW - 44, o), { ...o, cls: "i3" }));
      else out.push(txt(X0 + 46, y, clip(l.out, CW - 70, o), { ...o, cls: "ok" }));
    });
    return out.join("\n  ");
  },

  chips(d) {
    const out = [headline(d.title)];
    const chips = d.chips ?? [];
    const cols = chips.length > 4 ? 3 : 2;
    const rows = Math.ceil(chips.length / cols);
    const gap = 12;
    const w = (CW - gap * (cols - 1)) / cols;
    const h = (BOT - TOP_H - gap * (rows - 1)) / rows;
    chips.forEach((c, i) => {
      const x = X0 + (i % cols) * (w + gap);
      const y = TOP_H + Math.floor(i / cols) * (h + gap);
      out.push(rect(x, y, w, h, 12, "pn"));
      out.push(caps(x + 16, y + 26, c.label, "ac"));
      const o = { size: 24, mono: true, w: 600 };
      const size = fit(c.value, w - 32, o, 19);
      const vs = textW(c.value, { ...o, size }) <= w - 32 ? [c.value] : wrap(c.value, w - 32, { ...o, size: 19 }, 2);
      const vsize = vs.length > 1 ? 19 : size;
      vs.forEach((v, j) => out.push(txt(x + 16, y + 60 + j * 24, v, { ...o, size: vsize })));
      if (c.caption && vs.length === 1) out.push(txt(x + 16, y + h - 14, clip(c.caption, w - 32, { size: 15 }), { size: 15, cls: "i3" }));
    });
    return out.join("\n  ");
  },

  blocked(d) {
    const out = [headline(d.title)];
    const top = TOP_H;
    const h = BOT - top;
    const lw = 300;
    out.push(rect(X0, top, lw, h, 12, "pn"));
    out.push(caps(X0 + 18, top + 28, "Network"));
    (d.net ?? []).forEach((n, i) => {
      const y = top + 72 + i * 70;
      out.push(cross(X0 + 30, y - 7, 12));
      out.push(txt(X0 + 52, y, clip(n.host, lw - 70, { size: 21, mono: true, w: 600 }), { size: 21, mono: true, w: 600 }));
      out.push(txt(X0 + 52, y + 26, clip(n.error, lw - 70, { size: 16, mono: true }), { size: 16, mono: true, cls: "not" }));
    });
    const rx = X0 + lw + 14;
    const rw = X1 - rx;
    out.push(rect(rx, top, rw, h, 12, "pn"));
    out.push(caps(rx + 18, top + 28, "Clock"));
    const cx = rx + 62;
    const cy = top + 104;
    const r = 40;
    const s = num(d.seconds);
    const full = Math.max(10, Math.ceil(s / 10) * 10); // the dial's full turn, so a few seconds show as a real slice
    const a = ((Math.min(s, full) / full) * 360 - 90) * (Math.PI / 180);
    out.push(rect(cx - 7, cy - r - 13, 14, 8, 2, "i3m"));
    out.push(`<circle cx="${cx}" cy="${cy}" r="${r}" class="ln" stroke-width="3"/>`);
    for (let k = 0; k < 10; k++) {
      const t = (k / 10) * 2 * Math.PI - Math.PI / 2;
      out.push(line(cx + (r - 2) * Math.cos(t), cy + (r - 2) * Math.sin(t), cx + (r - 8) * Math.cos(t), cy + (r - 8) * Math.sin(t), "ed", 2));
    }
    out.push(`<path d="M${cx} ${cy} L${cx} ${cy - r + 4} A${r - 4} ${r - 4} 0 ${s / full > 0.5 ? 1 : 0} 1 ${n1(cx + (r - 4) * Math.cos(a))} ${n1(cy + (r - 4) * Math.sin(a))} Z" class="nom" opacity="0.35"/>`);
    out.push(line(cx, cy, cx + (r - 8) * Math.cos(a), cy + (r - 8) * Math.sin(a), "edn", 3));
    out.push(`<circle cx="${cx}" cy="${cy}" r="4" class="nom"/>`);
    out.push(txt(cx + r + 20, cy + 4, `${d.seconds} s`, { size: 36, w: 700 }));
    out.push(txt(cx + r + 20, cy + 30, "loop stopped", { size: 17, cls: "i2" }));
    if (d.after) out.push(txt(rx + 18, top + h - 44, clip(d.after, rw - 36, { size: 16 }), { size: 16, cls: "i3" }));
    if (d.counted) out.push(txt(rx + 18, top + h - 18, clip(d.counted, rw - 36, { size: 20, mono: true, w: 600 }), { size: 20, mono: true, w: 600 }));
    return out.join("\n  ");
  },

  flow(d) {
    const out = [headline(d.title)];
    const nodes = d.nodes ?? [];
    const edges = d.edges ?? [];
    const gap = nodes.length > 2 ? 52 : 120;
    const weight = nodes.map((nd) => (nd.wide ? 1.6 : 1)); // a wide node gets 1.6 shares of the row
    const unit = (CW - gap * (nodes.length - 1)) / weight.reduce((a, b) => a + b, 0);
    const xs = weight.map((_, i) => X0 + weight.slice(0, i).reduce((a, b) => a + b * unit + gap, 0));
    const w = unit;
    const branch = d.branch;
    const top = d.title ? TOP_H : TOP + 6;
    const h = branch ? 96 : Math.min(140, BOT - top - 10);
    const y = branch ? top : top + (BOT - top - h) / 2;
    const box = (x, y, w, h, nd) => {
      const tone = nd.tone === "no" ? "not" : nd.tone === "ok" ? "okt" : "";
      out.push(rect(x, y, w, h, 12, nd.tone === "acc" ? "acbs" : "pn", 'stroke-width="1.5"'));
      out.push(caps(x + 16, y + 28, nd.label, nd.tone === "acc" ? "ac" : "i3"));
      const o = { size: w > 200 ? 22 : 20, mono: true, w: 600 };
      const room = Math.max(1, Math.floor((h - 48 - (nd.sub ? 26 : 0)) / (o.size + 6)));
      const vs = wrap(nd.value, w - 32, o, room);
      vs.forEach((v, j) => out.push(txt(x + 16, y + 58 + j * (o.size + 6), v, { ...o, cls: tone })));
      if (nd.sub) out.push(txt(x + 16, y + h - 16, clip(nd.sub, w - 32, { size: 16 }), { size: 16, cls: "i3" }));
    };
    nodes.forEach((nd, i) => {
      const x = xs[i];
      const nw = weight[i] * unit;
      box(x, y, nw, h, nd);
      if (i < nodes.length - 1) {
        const ax = x + nw + 6;
        out.push(arrow(ax, y + h / 2, ax + gap - 12));
        const es = gap > 100 ? 18 : 14;
        if (edges[i]) out.push(txt(x + nw + gap / 2, y + h / 2 - 12, clip(edges[i], gap + 40, { size: es, w: 600 }), { size: es, w: 600, cls: "i3", anchor: "middle" }));
      }
    });
    if (branch) {
      const by = y + h + 22;
      const bh = BOT - by;
      const bx = X0 + w + gap;
      box(bx, by, X1 - bx, bh, branch.node);
      const sx = X0 + w / 2;
      out.push(`<path d="M${n1(sx)} ${n1(y + h + 6)} L${n1(sx)} ${n1(by + bh / 2 - 10)} Q${n1(sx)} ${n1(by + bh / 2)} ${n1(sx + 10)} ${n1(by + bh / 2)} L${n1(bx - 7)} ${n1(by + bh / 2)}" class="${branch.node.tone === "no" ? "edn" : "ed"}" stroke-width="2" stroke-linecap="round"/>`);
      out.push(arrowHead(bx - 6, by + bh / 2, branch.node.tone === "no" ? "edn" : "ed"));
      if (branch.edge) out.push(txt(sx + 18, by + bh / 2 - 12, branch.edge, { size: 14, w: 600, cls: "i3" }));
    }
    return out.join("\n  ");
  },

  rows(d) {
    const out = [headline(d.title)];
    const rows = d.rows ?? [];
    const stack = d.style === "stack";
    const bottom = d.note ? BOT - 34 : BOT;
    const rh = Math.min(stack ? 46 : 38, (bottom - TOP_H) / rows.length);
    const o = { size: 20, mono: true };
    const kw = rows.some((r) => r.key) ? Math.max(...rows.map((r) => textW(r.key ?? "", o))) + 16 : 0;
    rows.forEach((r, i) => {
      const y = TOP_H + i * rh;
      if (stack) {
        out.push(rect(X0 + 6, y + 6, CW - 6, rh - 8, 8, "lnf"));
        out.push(rect(X0, y, CW - 6, rh - 8, 8, "pn"));
      } else if (i % 2 === 0) out.push(rect(X0, y, CW, rh - 4, 8, "pf"));
      const ty = y + (rh - (stack ? 8 : 4)) / 2 + 7;
      const [p, pw] = r.badge ? pill(X1 - (stack ? 18 : 10), ty - 19, r.badge, "ok", { anchor: "end", size: 14 }) : ["", 0];
      if (r.key) out.push(txt(X0 + 14, ty, r.key, { ...o, cls: "i3" }));
      out.push(txt(X0 + 14 + kw, ty, clip(r.value, CW - kw - pw - 44, o), { ...o, w: 500 }));
      out.push(p);
    });
    if (d.note) out.push(check(X0 + 11, BOT - 10, 11) + txt(X0 + 30, BOT - 3, clip(d.note, CW - 30, { size: 19 }), { size: 19, cls: "i2" }));
    return out.join("\n  ");
  },

  diff(d) {
    const out = [];
    const lines = d.lines ?? [];
    const top = TOP - 2;
    const lh = 34;
    const ph = 46 + lines.length * lh + 12;
    out.push(rect(X0, top, CW, ph, 12, "pn"));
    out.push(txt(X0 + 18, top + 28, d.file, { size: 15, mono: true, cls: "i3" }));
    out.push(line(X0, top + 42, X1, top + 42, "ln", 1.5));
    const o = { size: 22, mono: true };
    lines.forEach((l, i) => {
      const y = top + 52 + i * lh;
      const op = l.op ?? " ";
      if (op !== " ") out.push(rect(X0 + 1, y, CW - 2, lh, 0, op === "-" ? "nob" : "okb"));
      if (op !== " ") out.push(txt(X0 + 18, y + 24, op, { ...o, w: 700, cls: op === "-" ? "not" : "okt" }));
      out.push(txt(X0 + 44, y + 24, clip(l.text, CW - 60, o), { ...o, w: op === " " ? 400 : 600, cls: op === " " ? "i3" : "" }));
    });
    if (d.result) {
      const y = top + ph + 34;
      out.push(check(X0 + 12, y - 7, 12) + txt(X0 + 34, y, clip(d.result, CW - 34, { size: 21, w: 600 }), { size: 21, w: 600 }));
    }
    return out.join("\n  ");
  },

  shared(d) {
    const out = [headline(d.title)];
    const bw = 182;
    const by = TOP_H;
    const bh = 104;
    const sbox = (x, s) => {
      out.push(rect(x, by, bw, bh, 12, s.gone ? "pf" : "pn"));
      if (s.gone) out.push(rect(x, by, bw, bh, 12, "ln", 'stroke-dasharray="6 5" stroke-width="2"'));
      out.push(caps(x + 16, by + 26, s.label, "i3"));
      out.push(txt(x + 16, by + 50, clip(s.id, bw - 32, { size: 15, mono: true }), { size: 15, mono: true, cls: "i3" }));
      const vs = fit(s.value, bw - 32, { size: 19, mono: true, w: 600 }, 15);
      out.push(txt(x + 16, by + 84, clip(s.value, bw - 32, { size: vs, mono: true, w: 600 }), { size: vs, mono: true, w: 600, cls: s.gone ? "i2" : "" }));
    };
    sbox(X0, d.left);
    sbox(X1 - bw, d.right);
    // The volume: a cylinder between and below them.
    const cx = W / 2;
    const cw = 176;
    const ct = by + 70;
    const ch = 104;
    const rx = cw / 2;
    const ry = 14;
    out.push(`<path d="M${cx - rx} ${ct} L${cx - rx} ${ct + ch} A${rx} ${ry} 0 0 0 ${cx + rx} ${ct + ch} L${cx + rx} ${ct} Z" class="acbs" stroke-width="1.5"/>`);
    out.push(`<ellipse cx="${cx}" cy="${ct}" rx="${rx}" ry="${ry}" class="acbs" stroke-width="1.5"/>`);
    out.push(txt(cx, ct + 40, clip(d.volume.path, cw - 16, { size: 13, mono: true }), { size: 13, mono: true, cls: "i2", anchor: "middle" }));
    out.push(txt(cx, ct + 76, d.volume.value, { size: fit(d.volume.value, cw - 24, { size: 28, mono: true, w: 700 }, 18), mono: true, w: 700, cls: "ac", anchor: "middle" }));
    out.push(txt(cx, ct + ch + 34, clip(`${d.volume.id}${d.volume.note ? ` · ${d.volume.note}` : ""}`, CW, { size: 15, mono: true }), { size: 15, mono: true, cls: "i3", anchor: "middle" }));
    // Writer → volume, volume → reader.
    const ay = ct + ch / 2 + 6;
    out.push(`<path d="M${X0 + bw / 2} ${by + bh + 6} L${X0 + bw / 2} ${ay - 10} Q${X0 + bw / 2} ${ay} ${X0 + bw / 2 + 10} ${ay} L${cx - rx - 8} ${ay}" class="eda" stroke-width="2.5" stroke-linecap="round" fill="none"/>` + arrowHead(cx - rx - 6, ay, "eda"));
    out.push(`<path d="M${cx + rx + 6} ${ay} L${X1 - bw / 2 - 10} ${ay} Q${X1 - bw / 2} ${ay} ${X1 - bw / 2} ${ay - 10} L${X1 - bw / 2} ${by + bh + 8}" class="eda" stroke-width="2.5" stroke-linecap="round" fill="none"/>` + arrowHead(X1 - bw / 2, by + bh + 6, "eda", -90));
    out.push(caps(X0 + bw / 2 + 16, ay - 12, "write", "ac", 12));
    out.push(caps(X1 - bw / 2 - 16, ay - 12, "read", "ac", 12, "end"));
    return out.join("\n  ");
  },

  logs(d) {
    const out = [];
    const rows = d.rows ?? [];
    const top = TOP - 2;
    const rh = 32;
    const ph = 42 + rows.length * rh + 6;
    out.push(rect(X0, top, CW, ph, 12, "pn"));
    out.push(caps(X0 + 18, top + 28, d.label ?? "Report"));
    const max = Math.max(...rows.map((r) => num(r.count)), 1);
    rows.forEach((r, i) => {
      const y = top + 40 + i * rh;
      const bad = num(r.code) >= 400;
      if (bad) out.push(rect(X0 + 1, y, CW - 2, rh - 2, 0, "nob"));
      out.push(txt(X0 + 18, y + 23, r.code, { size: 21, mono: true, w: 700, cls: bad ? "not" : "i2" }));
      const bx = X0 + 90;
      const bw = ((CW - 170) * num(r.count)) / max;
      out.push(rect(bx, y + 9, Math.max(8, bw), 14, 5, bad ? "nom" : "i3m"));
      out.push(txt(bx + bw + 12, y + 23, r.count, { size: 21, mono: true, w: 600, cls: bad ? "not" : "" }));
    });
    const ay = top + ph + 14;
    const size = 21;
    const lines = wrap(d.answer, CW - 40, { size, w: 600 }, 2);
    out.push(rect(X0, ay, CW, BOT - ay, 16, "acb"));
    out.push(caps(X0 + 20, ay + 27, "Agent", "ac"));
    lines.forEach((l, i) => out.push(txt(X0 + 20, ay + 54 + i * 27, l, { size, w: 600 })));
    return out.join("\n  ");
  },

  env(d) {
    const out = [];
    const settings = d.settings ?? [];
    const top = TOP - 2;
    const ph = 40 + settings.length * 34 + 8;
    out.push(rect(X0, top, CW, ph, 12, "pn"));
    out.push(caps(X0 + 18, top + 27, d.label ?? "Environment"));
    const o = { size: 20, mono: true, w: 600 };
    settings.forEach((s, i) => {
      const y = top + 40 + i * 34;
      out.push(rect(X0 + 1, y, CW - 2, 32, 0, "okb"));
      out.push(txt(X0 + 18, y + 23, "+", { ...o, w: 700, cls: "okt" }));
      out.push(txt(X0 + 44, y + 23, s.name, { ...o, cls: "ac" }));
      const nw = textW(`${s.name}=`, o);
      out.push(txt(X0 + 44 + nw - textW("=", o), y + 23, "=", { ...o, cls: "i3" }));
      out.push(txt(X0 + 44 + nw, y + 23, clip(s.value, CW - 70 - nw, o), o));
    });
    let y = top + ph + 22;
    if (d.chips?.length) {
      let x = X0;
      for (const c of d.chips) {
        const [p, w] = pill(x, y, c, "acc", { size: 15 });
        out.push(p);
        x += w + 10;
      }
      y += 56;
    }
    const rows = d.rows ?? [];
    const rh = Math.min(38, (BOT - y + 10) / Math.max(1, rows.length));
    const lw = rows.length ? Math.max(...rows.map((r) => textW(r.label, { size: 18, mono: true }))) + 20 : 0;
    rows.forEach((r, i) => {
      const ry = y + 14 + i * rh;
      out.push(check(X0 + 11, ry - 6, 10));
      out.push(txt(X0 + 32, ry, r.label, { size: 18, mono: true, cls: "i3" }));
      out.push(txt(X0 + 32 + lw, ry, clip(r.value, CW - 32 - lw, { size: 19, mono: true, w: 600 }), { size: 19, mono: true, w: 600 }));
    });
    return out.join("\n  ");
  },

  nest(d) {
    const out = [headline(d.title)];
    const top = TOP_H;
    out.push(rect(X0, top, CW, BOT - top, 14, "acb"));
    out.push(rect(X0, top, CW, BOT - top, 14, "eda", 'stroke-width="2" stroke-dasharray="7 6"'));
    out.push(caps(X0 + 18, top + 28, d.outer ?? "Sandbox", "ac"));
    const items = d.items ?? [];
    const gap = 14;
    const iw = (CW - 36 - gap * (items.length - 1)) / items.length;
    const iy = top + 44;
    const ih = BOT - iy - 18;
    items.forEach((it, i) => {
      const x = X0 + 18 + i * (iw + gap);
      out.push(rect(x, iy, iw, ih, 10, "pn", 'style="fill:var(--bg)"'));
      out.push(caps(x + 16, iy + 26, it.name));
      out.push(txt(x + 16, iy + 56, clip(it.image, iw - 32, { size: 22, mono: true, w: 700 }), { size: 22, mono: true, w: 700 }));
      out.push(txt(x + 16, iy + 86, clip(it.prints, iw - 32, { size: 17, mono: true }), { size: 17, mono: true, cls: "i2" }));
      if (it.status) out.push(pill(x + 16, iy + ih - 40, it.status, "ok", { size: 14, mono: true })[0]);
    });
    return out.join("\n  ");
  },
};
