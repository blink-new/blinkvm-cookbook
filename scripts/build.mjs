#!/usr/bin/env node
// Builds every generated file from the recipe folders, so pages can never drift from the tested code:
//   <section>/<recipe>/README.md   the recipe page (from recipe.json, the code files and assets/output.txt)
//   <section>/<recipe>/assets/output.svg   a picture of the recipe's real output
//   <section>/README.md            the section's index
//   README.md                      the cookbook's front page
//   llms.txt                       every recipe, for coding agents
//   cookbook.json                  everything the blinkvm.dev/cookbook/ gallery shows
//
//   node scripts/build.mjs                    write them
//   node scripts/build.mjs --check            exit 1 if any is stale or a recipe breaks a rule (CI runs this)
//   node scripts/build.mjs --measure results/results*.json   record run times, cost and output from a test run
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cardAlt, cardData, cardProblems, renderCard } from "./cards.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "blink-new/blinkvm-cookbook";
const GITHUB = `https://github.com/${REPO}`;
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const SITE = "https://blinkvm.dev/cookbook";
export const SDK_VERSION = "1.0.6";
const LANGS = {
  typescript: { label: "TypeScript", fence: "ts", main: "index.ts", needs: "Node 22.18 or later" },
  python: { label: "Python", fence: "python", main: "main.py", needs: "uv" },
  yaml: { label: "GitHub Actions", fence: "yaml", main: ".github/workflows/ci.yml", needs: "a GitHub repository" },
  shell: { label: "Shell", fence: "sh", main: "run.sh", needs: "bash and curl" },
};
const MODELS = {
  anthropic: { name: "Claude", key: "ANTHROPIC_API_KEY", vendor: "Anthropic" },
  openai: { name: "an OpenAI model", key: "OPENAI_API_KEY", vendor: "OpenAI" },
};
// Other sandbox vendors are named only in 11-migrate.
const VENDOR = /\bE2B\b|@e2b\/|\bE2B_[A-Z_]+|\be2b[-_.]|\bdaytona\b|\bVercel Sandbox\b|@vercel\/sandbox|\bCloudflare Sandbox\b|@cloudflare\/sandbox|\bModal\b|modal\.com|e2b\.dev/i;

const args = process.argv.slice(2);
const check = args.includes("--check");
const measureIdx = args.indexOf("--measure");

const read = (p) => readFileSync(p, "utf8");
const json = (p) => JSON.parse(read(p));

export function loadSections() {
  const sections = json(join(ROOT, "sections.json"));
  for (const s of sections) {
    const dir = join(ROOT, s.id);
    s.recipes = !existsSync(dir)
      ? []
      : readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "recipe.json")))
          .map((d) => ({ slug: d.name, section: s, dir: join(dir, d.name), ...json(join(dir, d.name, "recipe.json")) }))
          .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.slug.localeCompare(b.slug));
  }
  return sections;
}

const rel = (r) => relative(ROOT, r.dir);
const langsOf = (r) => Object.keys(r.languages ?? {});
const labelOf = (r, lang) => r.languages[lang]?.label ?? LANGS[lang]?.label ?? lang;
const mainFile = (r, lang) =>
  r.languages[lang].main ?? LANGS[lang]?.main ?? (/^uv run|python/.test(r.languages[lang].run) ? "main.py" : "index.ts");
const langDir = (r, lang) => join(r.dir, r.languages[lang].dir ?? lang);

/** What the page's picture shows, for screen readers: the recipe's own words, else the result card's text. */
function heroAlt(r) {
  if (r.imageAlt) return r.imageAlt;
  const t = heroImage(r) === "assets/card.svg" ? cardText(r, output(r)) : null;
  return t ? cardAlt(t) : "What the recipe prints";
}

/** The page's picture: a real screenshot or chart when there is one, else the result card, else the printed output. */
function heroImage(r) {
  if (r.image) return r.image;
  const o = output(r);
  return o && r.card && cardText(r, o) ? "assets/card.svg" : "assets/output.svg";
}

function seconds(r) {
  const m = r.measured?.runSeconds ?? {};
  const vals = Object.values(m).filter((v) => typeof v === "number");
  if (!vals.length) return null;
  return Math.max(...vals);
}

function fmtSeconds(s) {
  if (s == null) return "not measured yet";
  if (s < 10) return `about ${Math.max(1, Math.round(s))} s`;
  if (s < 90) return `about ${Math.round(s / 5) * 5} s`;
  return `about ${Math.round(s / 60)} min`;
}

function fmtCost(r) {
  const c = r.measured?.costUsdAtMost;
  if (c == null) return "not measured yet";
  if (c < 0.001) return "under $0.001";
  return `under $${(Math.ceil(c * 1000) / 1000).toFixed(3)}`;
}

function runSteps(r, lang) {
  const spec = r.languages[lang];
  const install = spec.install ? spec.install.replace(/ --silent| --no-audit| --no-fund| --quiet/g, "") : null;
  const run = spec.run.replace(/ --quiet/g, "");
  return [install, run].filter(Boolean).join(" && ");
}

const isWorkflow = (r) => langsOf(r).length > 0 && langsOf(r).every((l) => l === "yaml");
/** The language a variant is written in, whatever its tab is called (a "CrewAI" tab is Python). */
export const runtimeOf = (r, lang) => {
  if (lang === "yaml") return "yaml";
  const f = mainFile(r, lang);
  return f.endsWith(".py") ? "python" : f.endsWith(".ts") || f.endsWith(".js") || f.endsWith(".mjs") ? "typescript" : lang;
};
const RUNTIME_LABELS = { typescript: "TypeScript", python: "Python", yaml: "GitHub Actions" };
/** The languages a recipe is written in, each once: agent-cli's four agent tabs are "TypeScript, Python". */
const runtimesOf = (r) => [...new Set(langsOf(r).map((l) => RUNTIME_LABELS[runtimeOf(r, l)] ?? labelOf(r, l)))];
const modelOf = (r, lang) => MODELS[r.languages[lang].model ?? r.model] ?? null;
const modelsOf = (r) => [...new Map(langsOf(r).map((l) => modelOf(r, l)).filter(Boolean).map((m) => [m.key, m])).values()];
/** The measured run time. For a model recipe it was measured with CI's instant scripted replies, so a real model adds its own time. */
/** The measured time of each variant, or null. */
const variantSeconds = (r, lang) => (typeof r.measured?.runSeconds?.[lang] === "number" ? r.measured.runSeconds[lang] : null);
/** The run time across a recipe's variants: one value, or the range when variants differ ("about 1–6 s"). */
function timeRange(r) {
  const vals = langsOf(r).map((l) => variantSeconds(r, l)).filter((v) => v != null);
  if (!vals.length) return fmtSeconds(null);
  const lo = fmtSeconds(Math.min(...vals));
  const hi = fmtSeconds(Math.max(...vals));
  if (lo === hi) return hi;
  const n = (t) => t.replace(/^about /, "");
  // "about 1 s" and "about 15 s" become "about 1–15 s"; mixed units stay spelled out.
  return n(lo).split(" ")[1] === n(hi).split(" ")[1] ? `about ${n(lo).split(" ")[0]}–${n(hi)}` : `${lo} to ${n(hi)}`;
}
const timeLabel = (r) => `${timeRange(r)}${seconds(r) != null && modelsOf(r).length ? " plus the model's own time" : ""}`;
/** What a sandbox of the recipe's shape costs an hour (default 2 vCPUs and 2 GiB). */
const hourly = (r) => ((r.sandboxShape?.vcpus ?? 2) * 0.000006 + (r.sandboxShape?.memoryGiB ?? 2) * 0.000002) * 3600;
const exportsOf = (r, lang) => [...(r.exports ?? []), ...(lang ? (r.languages[lang].exports ?? []) : [])];
const dirOf = (r, lang) => r.languages[lang].dir ?? lang;

/** A code fence's language from a file name. */
function fenceFor(file) {
  const base = file.split("/").pop();
  if (/^Dockerfile/.test(base)) return "dockerfile";
  const ext = base.includes(".") ? base.split(".").pop() : "";
  return { py: "python", ts: "ts", tsx: "tsx", js: "js", mjs: "js", cjs: "js", json: "json", yml: "yaml", yaml: "yaml", sh: "sh", toml: "toml", csv: "csv", html: "html", css: "css", md: "markdown", txt: "text" }[ext] ?? "text";
}

/** The copy-paste prompt for a coding agent, for one variant (the first by default). */
export function agentPrompt(r, lang = langsOf(r)[0]) {
  if (isWorkflow(r)) {
    const wf = mainFile(r, lang);
    const done = r.agentDone ?? (r.pushTwice ? r.done : "the jobs you changed pass on a BlinkVM runner (their logs show a runner name starting with `odr-`).");
    return [
      `Move this repository's GitHub Actions jobs to BlinkVM runners, following the BlinkVM cookbook recipe "${r.title}".`,
      "1. Check that the repository is private and that the BlinkVM GitHub App is installed on it (https://blinkvm.dev/docs/runners/quickstart/). If it is not, stop and tell me.",
      `2. Use ${GITHUB}/blob/main/${rel(r)}/${dirOf(r, lang)}/${wf} as the reference.`,
      `3. ${r.agentTask ?? "In my workflows, change `runs-on: ubuntu-latest` to `runs-on: blink` (or a bigger label from https://blinkvm.dev/docs/runners/labels/). Change nothing else."}`,
      ...(r.pushTwice
        ? [
            "4. Push a branch and open a pull request. Wait for the first run to finish: it builds every layer and saves them to the cache.",
            `5. Push a second commit to the branch (an empty commit is enough) and wait for that run. Done when: ${done}`,
          ]
        : [`4. Push a branch and open a pull request. Done when: ${done}`]),
    ].join("\n");
  }
  const model = modelOf(r, lang);
  const lines = [
    `Run the BlinkVM cookbook recipe "${r.title}" and show me the result.`,
    "1. If BLINK_SANDBOX_API_KEY is not set, get a BlinkVM key by following https://blinkvm.dev/agents.txt.",
    ...exportsOf(r, lang).map((e) => `   Then: export ${e}`),
    `2. git clone --depth 1 ${GITHUB}.git && cd blinkvm-cookbook/${rel(r)}/${dirOf(r, lang)}`,
    `3. ${runSteps(r, lang)}`,
  ];
  if (model)
    lines.push(`   If ${model.key} is not set, run it from the cookbook root with a fixed model reply instead: npm run recipe -- ${r.slug}${langsOf(r).length > 1 ? `:${lang}` : ""}`);
  lines.push(`4. Done when: ${r.languages[lang].done ?? r.done}`);
  lines.push(`Then explain how ${dirOf(r, lang)}/${mainFile(r, lang)} works and how I would use it in my project.`);
  return lines.join("\n");
}

/** The dependencies in a Python file's PEP 723 script header, one or many lines; null without a header. */
export function scriptDeps(src) {
  const block = src.match(/^# \/\/\/ script\s*$([\s\S]*?)^# \/\/\/\s*$/m)?.[1];
  if (block == null) return null;
  const toml = block.split("\n").map((l) => l.replace(/^#\s?/, "")).join("\n");
  const list = toml.match(/^dependencies\s*=\s*\[([\s\S]*?)\]\s*$/m)?.[1] ?? "";
  return [...list.matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => (m[1] ?? m[2]).trim()).filter(Boolean);
}

/**
 * The same command with pip instead of uv: the variant's own steps, with only the `uv run … main.py` part replaced by
 * `pip install <the script header's dependencies> && python main.py` (arguments kept).
 */
function pipLine(r, lang = "python") {
  const spec = r.languages[lang];
  const file = mainFile(r, lang);
  const p = join(langDir(r, lang), file);
  if (!existsSync(p) || !/\buv run\b/.test(spec.run)) return null;
  const list = scriptDeps(read(p));
  if (!list?.length) return null;
  const pip = `pip install ${list.map((d) => (/[\[<>; ]/.test(d) ? `'${d}'` : d)).join(" ")} && python ${file}`;
  return runSteps(r, lang).replace(new RegExp(`uv run(?: --?[\\w-]+(?:[ =][^\\s-][^\\s]*)?)* ${file.replace(".", "\\.")}`), pip);
}

/**
 * The same Markdown with every link that points inside the repo made absolute (a GitHub URL), for text shown away from
 * the repo: the gallery on blinkvm.dev. Web links, mail links and anchors stay as they are.
 */
function absoluteLinks(md, r) {
  return String(md).replace(/\]\(([^)\s]+)\)/g, (all, target) => {
    if (/^([a-z]+:|#|\/)/i.test(target)) return all;
    const path = join(rel(r), target).split("\\").join("/");
    return `](${GITHUB}/${target.endsWith("/") || !/\.[A-Za-z0-9]+$/.test(target) ? "tree" : "blob"}/main/${path.replace(/\/$/, "")}${target.endsWith("/") ? "/" : ""})`;
  });
}

/** A path relative to the recipe folder, for links: `python/../form_app.py` becomes `form_app.py`. */
const recipePath = (r, lang, f) => relative(r.dir, join(langDir(r, lang), f)).split("\\").join("/");

/** The first variant's code in full; every other variant as a link to its own files, so the page stays short. */
function codeBlocks(r) {
  const [first, ...rest] = langsOf(r);
  const files = [mainFile(r, first), ...(r.languages[first].show ?? [])];
  const out = [`### ${labelOf(r, first)}: \`${recipePath(r, first, mainFile(r, first))}\``, ""];
  for (const f of files) {
    const p = join(langDir(r, first), f);
    if (!existsSync(p)) throw new Error(`${rel(r)}: ${first} file ${f} is missing`);
    if (files.length > 1) out.push(`\`${recipePath(r, first, f)}\``, "");
    out.push("```" + fenceFor(f), read(p).trimEnd(), "```", "");
  }
  const extra = r.languages[first].files ?? [];
  if (extra.length) out.push(`Also used: ${extra.map((f) => `[\`${recipePath(r, first, f)}\`](${recipePath(r, first, f)})`).join(", ")}.`, "");
  // Variants that share files (agent-cli runs one program per language for several agents) get one line per file set.
  const shown = new Set(files.map((f) => recipePath(r, first, f)));
  const others = new Map();
  for (const lang of rest) {
    // Its own files, plus the helpers it imports (`files`), so every variant's code is one click away.
    const paths = [...new Set([mainFile(r, lang), ...(r.languages[lang].show ?? []), ...(r.languages[lang].files ?? [])].map((f) => recipePath(r, lang, f)))].filter((p) => !shown.has(p));
    if (!paths.length) continue;
    const key = paths.join("|");
    others.set(key, { paths, labels: [...(others.get(key)?.labels ?? []), labelOf(r, lang)] });
  }
  if (others.size) {
    out.push(rest.length === 1 ? "The other variant:" : "The other variants:", "");
    for (const { paths, labels } of others.values())
      out.push(`- ${labels.map((l) => `**${l}**`).join(", ")}: ${paths.map((p) => `[\`${p}\`](${p})`).join(", ")}`);
    out.push("");
  }
  return out.join("\n");
}

/** Masks signed preview tokens and keys, so a recorded run can never publish one. */
export function redact(text) {
  return text
    .replace(/([?&](?:odr_preview|token|access_token|signature|sig)=)[^\s&"'<>)]+/g, "$1<token>")
    .replace(/\b(odr_sk_|blink_sec_|sk-ant-|sk-proj-)[A-Za-z0-9_-]{6,}/g, "$1<redacted>");
}

function output(r) {
  const p = join(r.dir, "assets", "output.txt");
  return existsSync(p) ? redact(read(p)).trimEnd() : null;
}

/** What one variant printed: its own recorded output, or the page's for the first variant. */
function variantOutput(r, lang) {
  if (lang === langsOf(r)[0]) return output(r);
  const p = join(r.dir, "assets", `output.${lang}.txt`);
  return existsSync(p) ? redact(read(p)).trimEnd() : null;
}

const needsOf = (r, lang) =>
  r.languages[lang].needs ?? LANGS[lang]?.needs ?? (runtimeOf(r, lang) === "python" ? "uv" : runtimeOf(r, lang) === "typescript" ? "Node 22.18 or later" : "see the code");

/** The "Run it" steps as Markdown, shared by the README and the gallery (cookbook.json `runMarkdown`). */
export function runItMarkdown(r) {
  const langs = langsOf(r);
  const out = [];
  if (isWorkflow(r)) {
    const lang = langs[0];
    const d = dirOf(r, lang);
    const wf = mainFile(r, lang);
    out.push(
      "1. Install the [BlinkVM GitHub App](https://blinkvm.dev/docs/runners/quickstart/) on a private repository.",
      `2. Copy [\`${wf}\`](${d}/${wf}) to \`${wf}\` at the root of that repository, or make the same change in your own workflow. To try the whole example, copy everything in [\`${d}/\`](${d}/) to the repository's root.`,
      `3. ${r.pushTwice ? "Push to `main` or open a pull request (the workflow runs on both), and wait for that run to finish: it saves the cache. Then push again (an empty commit is enough): the second run starts on a fresh runner and reuses the cache." : "Push to `main` or open a pull request: the workflow runs on both."} Done when ${r.done}`,
    );
    return out.join("\n");
  }
  out.push(
    "1. Set your BlinkVM key. [Get one](https://app.blinkvm.dev/app/keys) in the console, or let your coding agent sign up with [agents.txt](https://blinkvm.dev/agents.txt).",
    "",
    "   ```sh",
    "   export BLINK_SANDBOX_API_KEY=odr_sk_...",
    ...exportsOf(r).map((e) => `   export ${e}`),
    "   ```",
    "",
  );
  let n = 2;
  const models = modelsOf(r);
  if (models.length) {
    const keys = models.map((m) => `your ${m.vendor} key (\`export ${m.key}=...\`)`).join(" or ");
    out.push(`${n++}. Set ${keys}. No model key? Step ${n + (r.noClone ? 2 : 1)} has a command that runs it with the fixed reply CI uses.`, "");
  }
  if (r.noClone) {
    // Tested on every change by CI's quickstart job, from the same file at the commit under test.
    out.push(
      `${n++}. Run the ${labelOf(r, r.noClone)} version with nothing to clone ([uv](https://docs.astral.sh/uv/)):`,
      "",
      "   ```sh",
      `   uv run ${RAW}/${rel(r)}/${dirOf(r, r.noClone)}/${mainFile(r, r.noClone)}`,
      "   ```",
      "",
    );
  }
  out.push(
    `${n++}. ${r.noClone ? "Or get the code for every variant" : "Get the code"}:`,
    "",
    "   ```sh",
    `   git clone --depth 1 ${GITHUB}.git`,
    `   cd blinkvm-cookbook/${rel(r)}`,
    "   ```",
    "",
  );
  // One command to copy for the first variant (one per model provider, so an OpenAI key never runs a Claude
  // variant); the others as one line each; pip versions folded away.
  const command = (lang, run = runSteps(r, lang)) =>
    `cd ${dirOf(r, lang)} && ${(r.languages[lang].exports ?? []).map((e) => `export ${e} && `).join("")}${run}`;
  const needs = (lang) =>
    [needsOf(r, lang), modelOf(r, lang)?.key, variantSeconds(r, lang) != null ? `runs in ${fmtSeconds(variantSeconds(r, lang))}` : null]
      .filter(Boolean)
      .join(", ");
  const providers = modelsOf(r);
  const primaries =
    providers.length > 1 ? providers.map((m) => langs.find((l) => modelOf(r, l)?.key === m.key)).filter(Boolean) : [langs[0]];
  primaries.forEach((lang, i) => {
    const m = modelOf(r, lang);
    const lead = i === 0 ? `${n}. Run` : "   Or run";
    const what = langs.length > 1 ? `the ${labelOf(r, lang)} variant` : "it";
    const own = variantSeconds(r, lang) != null && langs.length > 1 ? `, runs in ${fmtSeconds(variantSeconds(r, lang))}` : "";
    out.push(`${lead} ${what}${providers.length > 1 ? ` with your ${m.vendor} key` : ""} (${needsOf(r, lang)}${own}):`, "", "   ```sh", `   ${command(lang)}`, "   ```", "");
  });
  const rest = langs.filter((l) => !primaries.includes(l));
  if (rest.length) {
    out.push("   Other variants, from the same folder:", "");
    for (const lang of rest) out.push(`   - **${labelOf(r, lang)}** (${needs(lang)}): \`${command(lang)}\``);
    out.push("");
  }
  if (providers.length)
    out.push(
      langs.length > 1
        ? `   No model key? From the cookbook root, \`npm run recipe -- ${r.slug}:<variant>\` runs one variant with the fixed reply CI uses, where \`<variant>\` is ${langs.map((l) => `\`${l}\``).join(", ")}; \`npm run recipe -- ${r.slug}\` runs them all.`
        : `   No model key? From the cookbook root, \`npm run recipe -- ${r.slug}\` runs it with the fixed reply CI uses.`,
      ...(r.interactive ? ["", "   That run checks the result automatically and then deletes the sandbox; with your own key, the program keeps the preview open for you."] : []),
      "",
    );
  // Everything else in one fold: pip instead of uv, and a prompt for a coding agent.
  const pips = langs.map((lang) => [lang, /\buv run\b/.test(r.languages[lang].run) ? pipLine(r, lang) : null]).filter(([, p]) => p);
  out.push("   <details><summary>More ways to run it</summary>", "");
  if (pips.length) {
    out.push("   No uv? The same with pip:", "");
    for (const [lang, pip] of pips) out.push(`   - **${labelOf(r, lang)}**: \`${command(lang, pip)}\``);
    out.push("");
  }
  out.push("   Or paste this prompt into your coding agent:", "", "   ```text", ...agentPrompt(r).split("\n").map((l) => `   ${l}`), "   ```", "", "   </details>", "");
  return out.join("\n").trimEnd();
}

function interactiveNote(r) {
  if (!r.interactive) return null;
  if (!r.interactive.holdSeconds)
    return `Time and cost are measured in CI, where nothing waits. In a terminal, the recipe ${r.interactive.what}; that sandbox costs $${hourly(r).toFixed(4)} an hour while it waits.`;
  const live = r.interactive.sandboxes ?? 1; // only the sandboxes still running during the wait
  const extra = (r.interactive.holdSeconds * live * hourly(r)) / 3600;
  return `Time and cost are measured in CI, where nothing waits. In a terminal, the recipe ${r.interactive.what ?? "waits for you"} for ${r.interactive.holdSeconds} s, which adds ${r.interactive.holdSeconds} s and about $${extra.toFixed(4)}.`;
}

export function recipeReadme(r) {
  const langs = langsOf(r);
  const models = modelsOf(r);
  const out = [];
  out.push(`# ${r.title}`, "", r.summary, "", `**Done when:** ${r.done}`, "");
  out.push(`![${heroAlt(r).replace(/[[\]]/g, "\\$&")}](${heroImage(r)})`, "");
  const modelNeed = models.length ? [`${models.map((m) => `an ${m.vendor}`).join(" or ")} key (optional, see below)`] : [];
  const needs = [...(isWorkflow(r) ? [] : ["a BlinkVM key"]), ...modelNeed, ...(r.needs ?? [])];
  out.push(
    `| ${isWorkflow(r) ? "Job takes" : "Runs in (after installing)"} | ${isWorkflow(r) ? "Runner cost per run" : "Sandbox cost per run (estimate)"} | Languages | You need |`,
    "| --- | --- | --- | --- |",
    `| ${timeLabel(r)} | ${fmtCost(r)} | ${runtimesOf(r).join(", ")} | ${needs.join(", ")} |`,
    "",
  );
  if (r.verifiedOn)
    out.push(`Verified on ${r.verifiedOn.where} on ${r.verifiedOn.date}${r.verifiedOn.run ? ` ([run](${r.verifiedOn.run}))` : ""}: ${r.verifiedOn.what}.`, "");
  const note = interactiveNote(r);
  if (note) out.push(note, "");
  out.push("## Run it", "", runItMarkdown(r), "");
  out.push("## The code", "", codeBlocks(r));
  // Recipe-level files not already linked from a variant's code.
  const linked = new Set(langsOf(r).flatMap((l) => (r.languages[l].files ?? []).map((f) => recipePath(r, l, f))));
  const extraFiles = (r.files ?? []).filter((f) => !linked.has(f));
  if (extraFiles.length) out.push(`Also in this recipe: ${extraFiles.map((f) => `[\`${f}\`](${f})`).join(", ")}.`, "");
  const o = output(r);
  out.push(isWorkflow(r) ? "## What you'll see on a BlinkVM runner" : "## What you'll see", "");
  if (o) out.push("```text", o, "```", "");
  else out.push("Not recorded yet: run `npm run recipe -- " + r.slug + "` from the cookbook root.", "");
  if (isWorkflow(r) && r.verifiedOn)
    out.push(`This is the log of the verified run on ${r.verifiedOn.date}. Every push to main also runs the example project on BlinkVM runners in this repository ([\`runners.yml\`](../../.github/workflows/runners.yml)), and every pull request from this repository checks this workflow's runner label and steps and runs the example project's own commands.`, "");
  if (models.length)
    out.push(
      `In CI, the model is replaced by a fixed script of replies (\`mock\` in [recipe.json](recipe.json)), the same on every run, so the test needs no model key, and CI checks that the sandbox's real output reached it. Everything that happens in the sandbox runs for real. With your own key, the model decides each step, so its words and actions will differ. Model calls add to the run time shown here, and to the sandbox cost only while a sandbox is running during the call.`,
      "",
    );
  if (r.how?.length) {
    // Three points in view; the rest one click away.
    out.push("## How it works", "", ...r.how.slice(0, 3).map((h) => `- ${h}`), "");
    if (r.how.length > 3) out.push("<details><summary>More details</summary>", "", ...r.how.slice(3).map((h) => `- ${h}`), "", "</details>", "");
  }
  if (r.next?.length) out.push("## Next steps", "", ...r.next.map((x) => (typeof x === "string" ? `- ${x}` : `- [${x.title}](${x.href})`)), "");
  if (isWorkflow(r)) out.push("<details>", "<summary>Copy a prompt for your coding agent</summary>", "", "```text", agentPrompt(r), "```", "", "</details>", "");
  out.push(
    `<sub>${
      isWorkflow(r)
        ? `CI checks this workflow on pull requests from this repository and on every push to main${r.verifiedOn ? `, and every push to main runs the example project on BlinkVM runners; last verified there on ${r.verifiedOn.date}` : ""}`
        : "CI runs this recipe against production BlinkVM on pull requests from this repository and on every push to main"
    } ([how we test](../../README.md#how-every-recipe-is-tested))${r.measured?.date ? `. Last measured ${r.measured.date}` : ""}.</sub>`,
    "",
  );
  return out.join("\n");
}

function sectionReadme(s) {
  const out = [`# ${s.title}`, "", s.intro, ""];
  if (!s.recipes.length) {
    out.push("Recipes for this section are on their way.", "");
    return out.join("\n");
  }
  out.push("| Recipe | What you get | Languages | Runs in |", "| --- | --- | --- | --- |");
  for (const r of s.recipes)
    out.push(
      `| [${r.title}](${r.slug}/) | ${r.summary} | ${runtimesOf(r).join(", ")} | ${timeLabel(r)} |`,
    );
  out.push("", `[All sections](../README.md)`, "");
  return out.join("\n");
}

function rootReadme(sections) {
  const head = read(join(ROOT, "scripts", "readme-head.md")).trimEnd();
  const all = sections.flatMap((s) => s.recipes);
  // Programs, not tabs: variants that run the same file (agent-cli's agents) count once.
  const files = [...new Set(all.flatMap((r) => langsOf(r).map((l) => join(langDir(r, l), mainFile(r, l)))))];
  const ts = files.filter((f) => f.endsWith(".ts")).length;
  const py = files.filter((f) => f.endsWith(".py")).length;
  const wf = files.filter((f) => /\.ya?ml$/.test(f)).length;
  const out = [
    head
      .replace("{{RECIPES}}", String(all.length))
      .replace("{{PROGRAMS}}", `${ts} TypeScript and ${py} Python programs${wf ? ` and ${wf} GitHub Actions workflows` : ""}`),
    "",
  ];
  out.push("## All recipes", "");
  for (const s of sections) {
    if (!s.recipes.length) continue;
    out.push(`### [${s.title}](${s.id}/)`, "", s.intro, "");
    for (const r of s.recipes) {
      const tags = [runtimesOf(r).join(", "), modelsOf(r).length ? `${modelsOf(r).map((m) => m.vendor).join(" or ")} key optional` : null]
        .filter(Boolean)
        .join(" · ");
      out.push(`- [${r.title}](${rel(r)}/): ${r.summary} <sub>${tags}</sub>`);
    }
    out.push("");
  }
  out.push(read(join(ROOT, "scripts", "readme-tail.md")).trimEnd(), "");
  return out.join("\n");
}

function llmsTxt(sections) {
  const out = [
    "# BlinkVM Cookbook",
    "",
    "> Runnable, tested recipes for BlinkVM sandboxes (Linux microVMs for AI agents) and BlinkVM GitHub Actions runners, in TypeScript and Python. Every TypeScript and Python program runs against production on every pull request from this repository and every push to main. SDKs: npm `@blinkdotnew/blinkvm`, PyPI `blinkvm`. Key: `BLINK_SANDBOX_API_KEY`; an agent can get one with https://blinkvm.dev/agents.txt.",
    "",
  ];
  for (const s of sections) {
    if (!s.recipes.length) continue;
    out.push(`## ${s.title}`, "");
    for (const r of s.recipes) {
      const langs = runtimesOf(r).join(", ");
      const keys = isWorkflow(r) ? "the BlinkVM GitHub App" : `a BlinkVM key${modelsOf(r).length ? ` (${modelsOf(r).map((m) => m.vendor).join(" or ")} key optional: CI uses a fixed reply)` : ""}`;
      // Each variant's main file too, so an agent can fetch the code it wants without reading the page first.
      const byFile = new Map();
      for (const l of langsOf(r)) {
        const file = `${dirOf(r, l)}/${mainFile(r, l)}`;
        byFile.set(file, [...(byFile.get(file) ?? []), labelOf(r, l)]);
      }
      const code = [...byFile].map(([file, labels]) => `[${labels.join(", ")}](${RAW}/${rel(r)}/${file})`).join("; ");
      out.push(`- [${r.title}](${RAW}/${rel(r)}/README.md): ${r.summary} ${langs}. Needs ${keys}. Code: ${code}.`);
    }
    out.push("");
  }
  return out.join("\n");
}

function cookbookJson(sections) {
  return JSON.stringify(
    {
      generated: "scripts/build.mjs",
      repo: GITHUB,
      sections: sections.map((s) => ({
        id: s.id,
        slug: s.id.replace(/^\d\d-/, ""),
        title: s.title,
        intro: s.intro,
        recipes: s.recipes.map((r) => ({
          slug: r.slug,
          path: rel(r),
          title: r.title,
          summary: r.summary,
          done: r.done,
          tags: r.tags ?? [],
          model: r.model ?? (modelsOf(r).length ? r.languages[langsOf(r)[0]].model ?? null : null),
          image: `${rel(r)}/${heroImage(r)}`,
          // The gallery card: the real picture when there is one, else the short output card.
          cardImage: `${rel(r)}/${heroImage(r) === "assets/output.svg" && output(r) ? "assets/card.svg" : heroImage(r)}`,
          imageAlt: heroAlt(r),
          measured: r.measured ?? null,
          timeLabel: timeLabel(r),
          costLabel: fmtCost(r),
          interactiveNote: interactiveNote(r),
          models: modelsOf(r).map((m) => m.vendor),
          verifiedOn: r.verifiedOn ?? null,
          output: output(r),
          how: (r.how ?? []).map((h) => absoluteLinks(h, r)),
          next: r.next ?? [], // relative on purpose: the gallery maps them to its own recipe pages
          prompt: agentPrompt(r),
          runMarkdown: absoluteLinks(runItMarkdown(r), r),
          kind: isWorkflow(r) ? "workflow" : "program",
          github: `${GITHUB}/tree/main/${rel(r)}`,
          languages: langsOf(r).map((lang) => ({
            id: lang,
            label: labelOf(r, lang),
            runtime: runtimeOf(r, lang),
            model: r.languages[lang].model ?? r.model ?? null,
            dir: r.languages[lang].dir ?? lang,
            run: runSteps(r, lang),
            prompt: agentPrompt(r, lang),
            output: variantOutput(r, lang),
            // The main file, the files the page shows, then helpers it imports, so the gallery can show all the code.
            files: [
              ...[mainFile(r, lang), ...(r.languages[lang].show ?? [])].map((f) => ({ name: f, code: read(join(langDir(r, lang), f)) })),
              ...[...new Set([...(r.languages[lang].files ?? []).map((f) => recipePath(r, lang, f)), ...(r.files ?? [])])]
                .filter((f) => /\.(py|ts|tsx|js|mjs|json|ya?ml|toml|sh|html|css|txt|md|csv|tsv|sql)$/.test(f) && existsSync(join(r.dir, f)))
                .map((f) => ({ name: f, code: read(join(r.dir, f)), helper: true })),
            ],
          })),
        })),
      })),
    },
    null,
    2,
  );
}

// --- Output pictures --------------------------------------------------------------------------------------------

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function terminalSvg(text, title, { maxCols = 92, maxLines = 26 } = {}) {
  let lines = text.replace(/\t/g, "  ").split("\n");
  if (lines.length > maxLines) lines = [...lines.slice(0, maxLines - 1), `… ${lines.length - maxLines + 1} more lines`];
  lines = lines.map((l) => (l.length > maxCols ? `${l.slice(0, maxCols - 1)}…` : l));
  const cw = 8.4;
  const lh = 20;
  const width = Math.max(560, Math.min(maxCols, Math.max(...lines.map((l) => l.length), 40)) * cw + 48);
  const height = 56 + lines.length * lh + 20;
  const body = lines
    .map((l, i) => {
      const y = 64 + i * lh;
      const cls = /^(Sandbox|Claude|GPT|Agent|PASS|Done|✓)/.test(l) ? "hl" : /^\s*(\$|>)/.test(l) ? "cmd" : "";
      return `<text x="24" y="${y}"${cls ? ` class="${cls}"` : ""} xml:space="preserve">${esc(l)}</text>`;
    })
    .join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width)}" height="${height}" viewBox="0 0 ${Math.round(width)} ${height}" role="img" aria-label="${esc(title)}">
  <style>
    text { font: 14px ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; fill: #d6dde6; }
    .hl { fill: #7ee2a8; } .cmd { fill: #8fc3ff; } .title { font-size: 12px; fill: #8b96a5; }
  </style>
  <rect width="100%" height="100%" rx="12" fill="#0e1116"/>
  <circle cx="22" cy="20" r="6" fill="#ff5f57"/><circle cx="42" cy="20" r="6" fill="#febc2e"/><circle cx="62" cy="20" r="6" fill="#28c840"/>
  <text x="${Math.round(width / 2)}" y="24" text-anchor="middle" class="title">${esc(title)}</text>
  ${body}
</svg>
`;
}

/**
 * The recipe's result picture, filled from its recorded output (and, for `card.code`, its own files). Returns null if
 * a pattern doesn't match, so a card can never claim something the run didn't print. See scripts/cards.mjs.
 */
export function cardText(r, out) {
  return cardData(r.card, out, (f) => {
    const p = join(r.dir, f);
    return existsSync(p) ? read(p) : null;
  });
}

/**
 * The lines worth showing on a small card: the ones the recipe's `expect` patterns check (its proof), plus the first
 * line. Falls back to the first and last lines when the patterns pick out fewer than three.
 */
function cardLines(text, r) {
  const lines = text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => l.replace(/\s{3,}/g, "  ").replace(/=+/g, (m) => (m.length > 3 ? "==" : m)).trimEnd());
  const patterns = [...(r.expect ?? []), ...langsOf(r).flatMap((l) => r.languages[l].expect ?? [])].map((p) => new RegExp(p));
  const proof = lines.filter((l, i) => i === 0 || patterns.some((re) => re.test(l)));
  const short = (l) => l.replace(/\b(h-[0-9a-f]{12})-[0-9a-f]{16}\b/g, "$1…").replace(/\b(sbx_[0-9a-z]{4})[0-9a-z]+/g, "$1…");
  // The first line (usually "Sandbox … is ready") and the last proof lines, which state the outcome.
  if (proof.length >= 3) return [proof[0], ...proof.slice(1).slice(-4)].map(short).join("\n");
  if (lines.length <= 6) return lines.map(short).join("\n");
  return [...lines.slice(0, 3), "…", ...lines.slice(-2)].map(short).join("\n");
}

// --- Rules ------------------------------------------------------------------------------------------------------

function lint(sections) {
  const problems = [];
  const titles = new Set();
  for (const s of sections) {
    for (const r of s.recipes) {
      const at = rel(r);
      for (const k of ["title", "summary", "done"]) if (!r[k]) problems.push(`${at}: recipe.json needs "${k}"`);
      if (r.title?.length > 72) problems.push(`${at}: title is ${r.title.length} characters; keep it under 72`);
      if (r.summary?.length > 170) problems.push(`${at}: summary is ${r.summary.length} characters; keep it under 170`);
      if (titles.has(r.title)) problems.push(`${at}: another recipe has the title "${r.title}"`);
      titles.add(r.title);
      if (!langsOf(r).length) problems.push(`${at}: recipe.json lists no languages`);
      if (!r.expect?.length && !langsOf(r).every((l) => r.languages[l].expect?.length))
        problems.push(`${at}: recipe.json needs "expect" patterns that prove it worked`);
      for (const lang of langsOf(r)) {
        const m = r.languages[lang].model ?? r.model;
        if (m && !MODELS[m]) problems.push(`${at}: ${lang}: model must be ${Object.keys(MODELS).join(" or ")}`);
        if (m && !(r.languages[lang].mock ?? r.mock)?.length) problems.push(`${at}: ${lang} calls a model, so it needs a "mock" script for CI`);
      }
      if (!r.next?.length) problems.push(`${at}: recipe.json needs "next" steps`);
      for (const k of Object.keys(r.measured?.runSeconds ?? {}))
        if (!r.languages?.[k]) problems.push(`${at}: measured.runSeconds has "${k}", which is not one of its languages; remeasure or delete it`);
      if (r.card && output(r) && !cardText(r, output(r))) problems.push(`${at}: a card.from pattern doesn't match the recorded output, so the card would state something the run didn't print`);
      if (r.card) for (const p of cardProblems(r.card, output(r) ? cardText(r, output(r)) : null)) problems.push(`${at}: ${p}`);
      if (r.card && r.image) problems.push(`${at}: has both a real image and a card; the card would never be shown, so delete "card"`);
      for (const e of [...(r.exports ?? []), ...langsOf(r).flatMap((l) => r.languages[l].exports ?? [])])
        if (/\.\.\.|<[^>]*>/.test(e)) problems.push(`${at}: export "${e}" is a placeholder; exports must be real values (model keys come from \`model\`)`);
      if (!r.how?.length) problems.push(`${at}: recipe.json needs "how" bullets`);
      const img = join(r.dir, heroImage(r));
      if (!existsSync(img) && !(/^assets\/(output|card)\.svg$/.test(heroImage(r)) && output(r))) problems.push(`${at}: no picture: add ${heroImage(r)} or record assets/output.txt`);
      for (const lang of langsOf(r)) {
        const spec = r.languages[lang];
        if (!spec.run) problems.push(`${at}: ${lang} needs a "run" command`);
        const d = langDir(r, lang);
        if (!existsSync(join(d, mainFile(r, lang)))) problems.push(`${at}: ${lang} main file ${mainFile(r, lang)} is missing`);
        if (mainFile(r, lang).endsWith(".ts")) {
          const pkg = existsSync(join(d, "package.json")) ? json(join(d, "package.json")) : null;
          if (!pkg) problems.push(`${at}: ${lang}/package.json is missing`);
          const v = pkg?.dependencies?.["@blinkdotnew/blinkvm"];
          if (v && v !== SDK_VERSION) problems.push(`${at}: pin @blinkdotnew/blinkvm to ${SDK_VERSION} (found ${v})`);
          for (const [name, ver] of Object.entries({ ...pkg?.dependencies, ...pkg?.devDependencies }))
            if (/^[\^~]|latest|\*/.test(String(ver))) problems.push(`${at}: pin ${name} to an exact version (found ${ver})`);
        }
        if (mainFile(r, lang).endsWith(".py") && existsSync(join(d, mainFile(r, lang)))) {
          const src = read(join(d, mainFile(r, lang)));
          const deps = scriptDeps(src);
          if (!deps) problems.push(`${at}: ${lang}/${mainFile(r, lang)} needs a PEP 723 script header with exact pins`);
          for (const dep of deps ?? []) {
            if (!/==/.test(dep) && !/@\s*git\+\S+@[0-9a-f]{40}$/.test(dep))
              problems.push(`${at}: pin ${dep} with == (or a git URL ending in @<40-character commit>) in ${lang}/${mainFile(r, lang)}'s script header`);
            const m = dep.match(/^blinkvm(?:\[[^\]]*\])?==(.+)$/);
            if (m && m[1] !== SDK_VERSION) problems.push(`${at}: pin blinkvm==${SDK_VERSION} in ${lang}'s script header`);
          }
        }
      }
      if (!s.id.endsWith("-migrate")) { // only 11-migrate may name other sandbox vendors
        const texts = [read(join(r.dir, "recipe.json"))];
        for (const lang of langsOf(r)) {
          const d = langDir(r, lang);
          for (const f of readdirSync(d, { recursive: true }))
            if (/\.(ts|py|json|md|ya?ml|sh|txt|toml)$/.test(String(f)) && !String(f).includes("node_modules") && !/(package-lock\.json|uv\.lock)$/.test(String(f)))
              texts.push(read(join(d, String(f))));
        }
        for (const t of texts) {
          const m = t.match(VENDOR);
          if (m) {
            problems.push(`${at}: names another sandbox vendor ("${m[0]}"); only 11-migrate may`);
            break;
          }
        }
      }
    }
  }
  return problems;
}

// --- Measure ----------------------------------------------------------------------------------------------------

function cleanOutput(text) {
  return redact(text)
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .split("\n")
    .filter((l) => !/^(Installed|Resolved|Prepared|Downloaded|Audited|Uninstalled|Building|Built) \d+ package|^npm (warn|notice|WARN)|^added \d+ packages|^\[runner\]/.test(l))
    .join("\n")
    .trim();
}

/**
 * Records run times, cost and output from result files (tests/run.mjs). A recipe is updated only from one run that
 * covers every current variant and passed: the newest such run wins, rows from different runs are never combined, and
 * the output comes from that run's own rows (never from a log file another run may have written). Anything else leaves
 * the recipe's last measurement as it is.
 */
/**
 * True when a recipe's code is the same now as at `revision`: every file in the recipe folder except the generated
 * README and pictures, and the parts of recipe.json that decide what runs. Unknown revisions count as different.
 */
function sameCodeAsRevision(r, revision) {
  if (!/^[0-9a-f]{7,40}$/.test(String(revision))) return false;
  const dir = rel(r);
  try {
    // Exit 0 means no difference between that commit and the working tree.
    execFileSync("git", ["diff", "--quiet", revision, "--", dir, `:(exclude)${dir}/README.md`, `:(exclude)${dir}/assets`, `:(exclude)${dir}/recipe.json`], { cwd: ROOT, stdio: "ignore" });
    const then = JSON.parse(execFileSync("git", ["show", `${revision}:${dir}/recipe.json`], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString());
    const runs = (x) => JSON.stringify([x.languages, x.env, x.envFromKey, x.sandboxShape, x.model, x.mock, x.modelReach]);
    return runs(then) === runs(json(join(r.dir, "recipe.json")));
  } catch {
    return false;
  }
}

/**
 * For each recipe, the result rows to record, or why its last measurement stays. Rows count only together with the
 * other rows of their own run (same run id and commit); the newest run that covers every current variant wins; it
 * must have passed, kept its output, and run the code the recipe has now.
 */
export function measureChoices(files, sections, { sameCode = sameCodeAsRevision } = {}) {
  const byRecipe = new Map(); // "section/recipe" -> Map(run|revision -> { run, revision, rows: Map(lang -> row) })
  for (const f of files)
    for (const x of json(f)) {
      const key = `${x.section}/${x.recipe}`;
      const runKey = `${x.run ?? ""}|${x.revision ?? ""}`;
      if (!byRecipe.has(key)) byRecipe.set(key, new Map());
      const runs = byRecipe.get(key);
      if (!runs.has(runKey)) runs.set(runKey, { run: x.run, revision: x.revision, rows: new Map() });
      runs.get(runKey).rows.set(x.lang, x);
    }
  const choices = [];
  for (const s of sections)
    for (const r of s.recipes) {
      const runs = byRecipe.get(rel(r));
      if (!runs || r.verifiedOn) continue; // verifiedOn: measured on real runners, not here
      const complete = [...runs.values()]
        .filter((g) => /^\d{4}-\d{2}-\d{2}T/.test(g.run ?? "") && g.revision && langsOf(r).every((l) => g.rows.has(l)))
        .sort((a, b) => (a.run < b.run ? -1 : a.run > b.run ? 1 : 0));
      const run = complete.at(-1);
      const rows = run ? langsOf(r).map((l) => run.rows.get(l)) : [];
      const why = !run
        ? "no single run with a run id and commit covers every variant"
        : rows.some((x) => !x.ok)
          ? "its newest complete run failed"
          : rows.some((x) => typeof x.output !== "string" || x.outputComplete === false || !cleanOutput(x.output))
            ? "a variant in that run kept no complete output"
            : !sameCode(r, run.revision)
              ? `its code changed since the run's commit ${String(run.revision).slice(0, 7)}`
              : null;
      choices.push(why ? { r, why } : { r, rows, date: run.run.slice(0, 10), revision: run.revision });
    }
  return choices;
}

function measure(files, sections) {
  let n = 0;
  const skipped = [];
  for (const { r, rows, why, date } of measureChoices(files, sections)) {
    if (why) {
      skipped.push(`${rel(r)} (${why})`);
      continue;
    }
    const manifest = join(r.dir, "recipe.json");
    const data = json(manifest);
    data.measured = {
      runSeconds: Object.fromEntries(rows.map((x) => [x.lang, x.runSeconds])),
      costUsdAtMost: Math.max(...rows.map((x) => x.costUsdAtMost)),
      sandboxes: Math.max(...rows.map((x) => x.sandboxes)),
      date,
    };
    writeFileSync(manifest, `${JSON.stringify(data, null, 2)}\n`);
    mkdirSync(join(r.dir, "assets"), { recursive: true });
    // The first variant's output is the page's; every other variant keeps its own for the gallery's tabs.
    rows.forEach((x, i) => {
      const text = typeof x.output === "string" && x.outputComplete !== false ? cleanOutput(x.output) : "";
      if (text) writeFileSync(join(r.dir, "assets", i === 0 ? "output.txt" : `output.${x.lang}.txt`), `${text}\n`);
    });
    n++;
  }
  console.log(`Recorded ${n} recipes from ${files.length} result file(s).`);
  if (skipped.length) console.log(`Left unchanged: ${skipped.join(", ")}`);
}

// --- Main -------------------------------------------------------------------------------------------------------

function main() {
  let sections = loadSections();
  if (measureIdx >= 0) {
    measure(args.slice(measureIdx + 1).filter((a) => !a.startsWith("--")), sections);
    sections = loadSections();
  }
  const files = new Map();
  const stale = []; // generated pictures nothing uses any more
  for (const s of sections) {
    for (const r of s.recipes) {
      files.set(join(r.dir, "README.md"), recipeReadme(r));
      const o = output(r);
      if (o) {
        // Outputs of variants a recipe no longer has.
        for (const f of existsSync(join(r.dir, "assets")) ? readdirSync(join(r.dir, "assets")) : []) {
          const m = f.match(/^output\.(.+)\.txt$/);
          if (m && (!r.languages?.[m[1]] || m[1] === langsOf(r)[0])) stale.push(join(r.dir, "assets", f));
        }
        // The terminal picture is drawn only for recipes that show it; a result card replaces it everywhere else.
        if (heroImage(r) === "assets/output.svg") files.set(join(r.dir, "assets", "output.svg"), terminalSvg(o, `${r.slug} · ${labelOf(r, langsOf(r)[0])}`));
        else stale.push(join(r.dir, "assets", "output.svg"));
        // The result card: the page picture and gallery card for recipes without a real screenshot or chart. Recipes
        // with a real picture use it everywhere, so they get no card.
        const footer =
          isWorkflow(r) && r.verifiedOn
            ? `Verified on BlinkVM runners · ${r.verifiedOn.date}`
            : `${modelsOf(r).length ? "Real sandbox run, scripted model reply" : "Real run on BlinkVM"}${r.measured?.date ? ` · ${r.measured.date}` : ""}`;
        const ctx = { section: s.title, accent: s.accent ?? "#22c55e", footer };
        if (r.image) stale.push(join(r.dir, "assets", "card.svg"));
        else {
          const t = cardText(r, o);
          const proof = { kind: "terminal", title: r.slug, lines: cardLines(o, r).split("\n").map((l) => ({ out: l })), alt: `What ${r.slug} printed` };
          files.set(join(r.dir, "assets", "card.svg"), renderCard(t ?? proof, ctx));
        }
      }
    }
    if (s.recipes.length) files.set(join(ROOT, s.id, "README.md"), sectionReadme(s));
  }
  files.set(join(ROOT, "README.md"), rootReadme(sections));
  files.set(join(ROOT, "llms.txt"), llmsTxt(sections));
  files.set(join(ROOT, "cookbook.json"), `${cookbookJson(sections)}\n`);
  const problems = lint(sections);
  if (check) {
    for (const [p, text] of files) if (!existsSync(p) || read(p) !== text) problems.push(`${relative(ROOT, p)} is stale: run node scripts/build.mjs`);
    for (const p of stale) if (existsSync(p)) problems.push(`${relative(ROOT, p)} is no longer used: run node scripts/build.mjs`);
    if (problems.length) {
      console.error(problems.map((p) => `- ${p}`).join("\n"));
      process.exit(1);
    }
    console.log(`All ${sections.reduce((n, s) => n + s.recipes.length, 0)} recipes pass the rules and every generated file is current.`);
    return;
  }
  for (const [p, text] of files) if (!existsSync(p) || read(p) !== text) writeFileSync(p, text);
  for (const p of stale) if (existsSync(p)) rmSync(p);
  if (problems.length) console.warn(`Rules to fix:\n${problems.map((p) => `- ${p}`).join("\n")}`);
  console.log(`Wrote ${files.size} generated files.`);
}

// Compare paths, not URLs: a folder name with a space is %20 in the URL.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
