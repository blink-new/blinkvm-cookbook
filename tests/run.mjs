#!/usr/bin/env node
// Runs cookbook recipes against production BlinkVM and fails on any error.
//
//   node tests/run.mjs                          every recipe, every language
//   node tests/run.mjs hello-sandbox            one recipe, by its folder name (or section/folder)
//   node tests/run.mjs agent-cli:codex-typescript   one variant of a recipe
//   node tests/run.mjs --section 02-code-interpreter --lang python   variants written in Python, whatever their tab is called
//   node tests/run.mjs --show hello-sandbox     print each run's output as well
//   node tests/run.mjs --list                   what would run
//
// Each recipe folder holds a recipe.json. For each language it lists, the runner installs dependencies (without the
// BlinkVM key in the environment), runs the recipe's command with a timeout, and checks:
//   1. the command exits 0;
//   2. every pattern in `expect` matches what the run printed;
//   3. a recipe with a `model` called the scripted model (tests/mock-llm.mjs) and, when it lists `expectToolResult`,
//      sent the sandbox's real output back to it. CI has no model key: ANTHROPIC_BASE_URL and OPENAI_BASE_URL point at
//      a stand-in that answers with the recipe's fixed `mock` turns. With `"modelReach": "sandbox"` (an agent that
//      calls the model from inside a sandbox) the stand-in runs in a sandbox of its own with a public port;
//   4. the recipe left nothing behind. tests/track/ records every sandbox, template, snapshot, volume and secret the
//      recipe's own create calls answered with; the runner checks each by that id, deletes any left over, and fails the
//      recipe. It never deletes an id it only saw printed, and it never lists the team's sandboxes to delete matches.
//      A printed sandbox id the tracker never saw fails the recipe, because then the runner cannot prove cleanup.
// Results go to results/results*.json, logs to results/logs/, and in GitHub Actions a table to the job summary.
import { execFileSync, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runtimeOf } from "../scripts/build.mjs";
import { startMockModel } from "./mock-llm.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const API = (process.env.BLINK_SANDBOX_URL ?? "https://api.blinkvm.dev").replace(/\/+$/, "").replace(/\/v1$/, "");
const DOMAIN = process.env.BLINKVM_DOMAIN ?? new URL(API).hostname.replace(/^api\./, "");
// List price (https://blinkvm.dev/pricing/): $0.000006 per vCPU-second plus $0.000002 per GiB-second, so the default
// 2 vCPU, 2 GiB sandbox is $0.0576 an hour. A recipe on a bigger template states its shape in recipe.json.
const usdPerSecond = (shape = {}) => (shape.vcpus ?? 2) * 0.000006 + (shape.memoryGiB ?? 2) * 0.000002;
// Sandbox ids: native ones, and the compatible API's short ids when a line names them as a sandbox.
const ID_IN_OUTPUT = /\b(h-[0-9a-f]{12}-[0-9a-f]{16}|sbx_[0-9a-z]{8,})\b|(?<=\b[Ss]andbox:? )([0-9a-z]{20,24})\b/g;

// Flags are parsed strictly: an unknown flag, a missing value or a stray `=` stops the runner before any paid work.
const VALUE_FLAGS = new Set(["--section", "--lang", "--concurrency"]);
const BOOL_FLAGS = new Set(["--list", "--show"]);
const opts = {};
const filters = [];
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      filters.push(a);
      continue;
    }
    const [name, inline] = a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
    if (BOOL_FLAGS.has(name) && inline === undefined) opts[name] = true;
    else if (VALUE_FLAGS.has(name)) {
      const value = inline ?? argv[++i];
      if (!value || value.startsWith("--")) {
        console.error(`${name} needs a value`);
        process.exit(2);
      }
      opts[name] = value;
    } else {
      console.error(`Unknown option ${a}. Options: ${[...VALUE_FLAGS].map((f) => `${f} <value>`).join(", ")}, ${[...BOOL_FLAGS].join(", ")}`);
      process.exit(2);
    }
  }
}
const onlySection = opts["--section"];
const onlyLang = opts["--lang"];
const concurrency = Number(opts["--concurrency"] ?? process.env.COOKBOOK_CONCURRENCY ?? 4);
if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error(`--concurrency must be a positive whole number (got ${opts["--concurrency"] ?? process.env.COOKBOOK_CONCURRENCY})`);
  process.exit(2);
}
const listOnly = Boolean(opts["--list"]);
const show = Boolean(opts["--show"]);

const KEY = process.env.BLINK_SANDBOX_API_KEY ?? process.env.BLINKVM_API_KEY;
// Every result row names the run and commit it came from, so measurements never mix runs (scripts/build.mjs --measure).
const RUN_ID = `${new Date().toISOString()}-${process.pid}`;
const REVISION = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return null;
  }
})();
const STRIPPED_ENV =
  /^(BLINK_SANDBOX_API_KEY|BLINKVM_API_KEY|E2B_API_KEY|(ANTHROPIC|OPENAI|GEMINI|GOOGLE|GOOGLE_GENERATIVE_AI|OPENROUTER|MISTRAL|GROQ|XAI|TOGETHER|FIREWORKS|DEEPSEEK|COHERE)_(API_KEY|BASE_URL|API_BASE)|ANTHROPIC_AUTH_TOKEN)$/;
// Track files live here; CI sweeps this folder after every job, even a cancelled one (tests/cleanup.mjs).
const TRACK_DIR = process.env.COOKBOOK_TRACK_DIR ?? join(tmpdir(), "cookbook-track");
mkdirSync(TRACK_DIR, { recursive: true });
const trackFiles = new Map(); // track file -> when its recipe started (the ownership cutoff for templates)
const children = new Set();
// Set the moment the runner is told to stop: no job starts and no command spawns after that.
let stopping = false;
if (!KEY && !listOnly) {
  console.error("Set BLINK_SANDBOX_API_KEY to a BlinkVM key: https://blinkvm.dev/docs/api-keys/");
  process.exit(2);
}

/** Every (recipe, language) job, in section and recipe order. */
export function discover(root = ROOT) {
  const jobs = [];
  const sections = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^\d\d-/.test(d.name))
    .map((d) => d.name)
    .sort();
  // A filter names a recipe exactly, by folder or section/folder, optionally with one :variant. Anything else (an empty
  // part, a second colon) is refused before any paid work starts.
  const bad = filters.filter((f) => !/^[\w.-]+(?:\/[\w.-]+)?\/?(?::[\w.-]+)?$/.test(f));
  if (bad.length) {
    console.error(`Not a recipe name: ${bad.map((f) => JSON.stringify(f)).join(", ")}. Use <recipe>, <section>/<recipe> or <recipe>:<variant>.`);
    process.exit(2);
  }
  const wanted = filters.map((f) => {
    const [recipe, variant] = f.split(":");
    return { f, recipe: recipe.replace(/\/+$/, ""), variant, hit: false };
  });
  for (const section of sections) {
    if (onlySection && section !== onlySection && !section.endsWith(`-${onlySection}`)) continue;
    for (const name of readdirSync(join(root, section)).sort()) {
      const manifest = join(root, section, name, "recipe.json");
      if (!existsSync(manifest)) continue;
      const matches = wanted.filter((w) => w.recipe === name || w.recipe === `${section}/${name}`);
      if (wanted.length && !matches.length) continue;
      const recipe = JSON.parse(readFileSync(manifest, "utf8"));
      for (const [lang, spec] of Object.entries(recipe.languages ?? {})) {
        if (matches.length && !matches.some((w) => !w.variant || w.variant === lang)) continue;
        if (onlyLang && lang !== onlyLang && runtimeOf(recipe, lang) !== onlyLang) continue;
        for (const w of matches) if (!w.variant || w.variant === lang) w.hit = true;
        jobs.push({ section, name, lang, spec, recipe, dir: join(root, section, name, spec.dir ?? lang) });
      }
    }
  }
  const missed = wanted.filter((w) => !w.hit);
  if (missed.length) {
    console.error(`No recipe or variant matches ${missed.map((w) => `"${w.f}"`).join(", ")}. See them all with: npm run recipe -- --list`);
    process.exit(2);
  }
  return jobs;
}

function sh(cmd, cwd, env, timeoutMs) {
  if (stopping) return Promise.resolve({ code: 130, output: "[runner] stopped before this command started\n" });
  return new Promise((done) => {
    const child = spawn("bash", ["-o", "pipefail", "-c", cmd], { cwd, env, detached: true });
    children.add(child.pid);
    let output = "";
    let timedOut = false;
    const take = (d) => {
      output += d.toString();
      if (output.length > 2_000_000) output = output.slice(-1_000_000);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const timer = setTimeout(() => {
      timedOut = true;
      output += `\n[runner] timed out after ${Math.round(timeoutMs / 1000)} s\n`;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {}
    }, timeoutMs);
    child.on("close", (code) => {
      children.delete(child.pid);
      clearTimeout(timer);
      done({ code: timedOut ? 124 : (code ?? 1), output });
    });
  });
}

/** One API call. GET and DELETE are retried on network errors and 5xx; a POST or PUT is sent once, so a lost answer
 * never makes a second, untracked resource. */
async function api(method, path, { body, headers, base = API } = {}) {
  const retries = method === "GET" || method === "DELETE" ? 2 : 0;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${KEY}`,
          "user-agent": "blinkvm-cookbook-tests",
          ...(body !== undefined ? { "content-type": typeof body === "string" ? "application/octet-stream" : "application/json" } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      if (res.status >= 500 && attempt < retries) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      let parsed = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {}
      return { status: res.status, body: parsed, text };
    } catch (e) {
      if (attempt >= retries) return { status: 0, body: { error: String(e) }, text: String(e) };
      await pause(1000 * (attempt + 1));
    }
  }
}

// Waits between retries; tests/harness.test.mjs shrinks them with COOKBOOK_WAIT_SCALE.
const pause = (ms) => new Promise((r) => setTimeout(r, ms * Number(process.env.COOKBOOK_WAIT_SCALE ?? 1)));

const GONE = new Set(["killed", "deleted", "stopped", "terminated", "gone"]);

/** Masks signed preview URLs and keys in anything the runner writes: logs, results, the console, CI artifacts. */
export function redactOutput(text) {
  let t = String(text)
    .replace(/([?&](?:odr_preview|token|access_token|signature|sig)=)[^\s&"'<>)]+/g, "$1<token>")
    .replace(/\b(odr_sk_|blink_sec_|sk-ant-|sk-proj-)[A-Za-z0-9_-]{6,}/g, "$1<redacted>");
  if (KEY) t = t.split(KEY).join("<blinkvm-key>");
  return t;
}

/** The team's template names right now, or null if the list can't be read (then no template is ever deleted). */
async function templateNames() {
  const res = await api("GET", "/v1/templates");
  if (res.status !== 200 || !Array.isArray(res.body?.templates)) return null;
  return res.body.templates.map((t) => t.name).filter(Boolean);
}

/**
 * Deletes one resource the run owns and says what happened, for the leftovers report. A 409 (a volume or template still
 * attached for a few seconds after its sandbox goes) and transient failures (no answer, 5xx) are retried; success
 * needs a 2xx or 404/410 answer and then a GET that finds it gone.
 */
async function deleteAndConfirm(path) {
  let del;
  for (let i = 0; i < 12; i++) {
    del = await api("DELETE", path);
    if (!(del.status === 409 || del.status === 0 || del.status >= 500)) break;
    await pause(3000);
  }
  if (!(del.status < 300 && del.status >= 200) && del.status !== 404 && del.status !== 410) return `delete FAILED: HTTP ${del.status}`;
  for (let i = 0; i < 10; i++) {
    const info = await api("GET", path);
    const state = String(info.body?.status ?? info.body?.state ?? "").toLowerCase();
    if (info.status === 404 || info.status === 410 || (info.status === 200 && GONE.has(state))) return "deleted";
    if (info.status === 405) return "deleted (this kind can't be read back; the delete answered 2xx)";
    await pause(2000);
  }
  return "delete answered but it still exists";
}

/**
 * Deletes what a recipe left behind, by the ids its own create calls answered with. Returns what was left (and what
 * could not be checked). `since` is when the recipe started: a template counts as the recipe's own only when it was
 * first created after that, so a rebuild of an older template is never deleted.
 */
export async function cleanUp(tracked, { since = Number.POSITIVE_INFINITY } = {}) {
  const left = [];
  const gone = (status) => status === 404 || status === 410;
  // Template names that existed when the recipe started: never deleted, even when rebuilt during the run.
  const pre = tracked.find((t) => t.kind === "pre-templates");
  const preTemplates = pre ? new Set(pre.names ?? []) : null;
  // A scripted-model create whose answer was lost (or cut off by a cancel): find its sandbox by the attempt's unique
  // marker, then check and delete it by id like any other. A marker whose create answered is already tracked by id.
  const answered = new Set(tracked.filter((t) => t.kind === "sandbox" && t.marker).map((t) => t.marker));
  const found = [];
  for (const m of tracked.filter((t) => t.kind === "marker" && !answered.has(t.id))) {
    const { ids, error } = await reconcileMarker(m.id);
    if (error) left.push(`scripted-model sandbox for marker ${m.id}: lookup failed (${error}), so it may still exist`);
    for (const id of ids) found.push({ kind: "sandbox", id, created: true, runner: true });
  }
  tracked = [...tracked.filter((t) => t.kind !== "marker" && t.kind !== "pre-templates"), ...found];
  // Sandboxes first: a template or volume still in use by a sandbox cannot be deleted.
  const order = { sandbox: 0, snapshot: 1, volume: 2, secret: 3, template: 4 };
  for (const t of [...tracked].sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9))) {
    const { kind, id } = t;
    const enc = encodeURIComponent(id);
    if (kind === "sandbox") {
      const info = await api("GET", `/v1/sandboxes/${enc}`);
      if (gone(info.status)) continue;
      const status = String(info.body?.status ?? info.body?.state ?? "").toLowerCase();
      if (info.status === 200 && GONE.has(status)) continue;
      if (info.status !== 200) {
        left.push(`sandbox ${id}: state unknown (HTTP ${info.status})`);
        continue;
      }
      left.push(`sandbox ${id} (${status}; ${await deleteAndConfirm(`/v1/sandboxes/${enc}`)})`);
      continue;
    }
    const path = { template: "templates", volume: "volumes", secret: "secrets", snapshot: "snapshots" }[kind];
    if (!path) continue;
    const info = await api("GET", `/v1/${path}/${enc}`);
    if (gone(info.status)) continue;
    if (info.status !== 200 && info.status !== 405) {
      left.push(`${kind} ${id}: state unknown (HTTP ${info.status})`);
      continue;
    }
    let owned = t.created === true && kind !== "template";
    if (kind === "template" && info.status === 200) {
      // A build answers 202 for a new template and for a rebuild alike. It is ours only if its name was absent when
      // the recipe started, it was created after that, and its current build is the one the recipe started.
      const created = Number(info.body?.createdAt ?? 0);
      owned =
        preTemplates !== null &&
        !preTemplates.has(id) &&
        created >= since - 5000 &&
        (!t.buildSandboxId || info.body?.buildSandboxId === t.buildSandboxId);
    }
    if (!owned) {
      left.push(`${kind} ${id} still exists (not deleted: the runner can't prove the recipe created it)`);
      continue;
    }
    left.push(`${kind} ${id} (${await deleteAndConfirm(`/v1/${path}/${enc}`)})`);
  }
  return left;
}

export function readTracked(file) {
  const seen = new Map();
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        const k = `${r.kind}:${r.id}`;
        if (!seen.has(k))
          seen.set(k, {
            kind: r.kind,
            id: r.id,
            names: r.names,
            created: r.created === true,
            buildSandboxId: r.buildSandboxId,
            at: Math.min(r.started ?? r.at, r.at),
            runner: r.runner === true,
            marker: r.marker,
          });
      } catch {}
    }
  }
  return [...seen.values()];
}

/**
 * The ids of the sandboxes whose labels carry this exact, attempt-unique marker (a create whose answer was lost). New
 * sandboxes can take a moment to show up, so an empty answer is retried for about 16 s. Only exact marker matches
 * count, even if the server ignored the filter. `error` is set when the list itself could not be read.
 */
export async function reconcileMarker(marker) {
  let error = null;
  for (let i = 0; i < 8; i++) {
    const list = await api("GET", `/v1/sandboxes?limit=100&label=${encodeURIComponent(`cookbookMarker:${marker}`)}`);
    if (list.status !== 200 || !Array.isArray(list.body?.sandboxes)) error = `HTTP ${list.status}`;
    else {
      error = null;
      const ids = list.body.sandboxes
        .filter((s) => (s.labels ?? s.metadata ?? {}).cookbookMarker === marker)
        .map((s) => s.id ?? s.sandboxID)
        .filter(Boolean);
      if (ids.length) return { ids, error: null };
    }
    await pause(2000);
  }
  return { ids: [], error };
}

/**
 * The scripted model in a sandbox of its own whose port anyone can reach, for agents that call the model from inside
 * a sandbox. The sandbox is made through the compatible create route, which is the one that offers public ports.
 */
async function startPublicMock(script, trackFile, lifetimeSeconds) {
  // Sent once (no retry), with a marker unique to this attempt, and it deletes itself shortly after the job's own
  // timeout even if the runner dies. If the answer is lost, the marker finds the sandbox it may have made.
  const marker = `cookbook-model-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  appendFileSync(trackFile, `${JSON.stringify({ kind: "marker", id: marker, at: Date.now(), runner: true })}\n`);
  const made = await api("POST", "/sandboxes", {
    body: { templateID: "base", timeout: lifetimeSeconds, network: { allowPublicTraffic: true }, metadata: { cookbookMarker: marker } },
    headers: { "x-api-key": KEY, authorization: "" },
  });
  const id = made.body?.sandboxID;
  // A create answer carries access tokens, so name only its status and error fields, never the body.
  const why = [made.body?.code, made.body?.message ?? made.body?.error].filter((x) => typeof x === "string").join(": ");
  if (!id) throw new Error(`could not start the scripted model sandbox: HTTP ${made.status}${why ? ` (${why.slice(0, 200)})` : ""}`);
  appendFileSync(trackFile, `${JSON.stringify({ kind: "sandbox", id, created: true, at: Date.now(), runner: true, marker })}\n`);
  const put = (path, content) => api("PUT", `/v1/sandboxes/${id}/files?path=${encodeURIComponent(path)}`, { body: content });
  await put("/tmp/model/mock-llm.mjs", readFileSync(join(ROOT, "tests", "mock-llm.mjs"), "utf8"));
  await put("/tmp/model/script.json", JSON.stringify(script));
  await api("POST", `/v1/sandboxes/${id}/exec`, {
    body: { cmd: "cd /tmp/model && (nohup node mock-llm.mjs @script.json 4010 0.0.0.0 > mock.log 2>&1 </dev/null &) && sleep 1", timeoutSeconds: 30 },
  });
  const url = `https://4010-${id}.${DOMAIN}`;
  let ready = false;
  for (let i = 0; i < 30 && !ready; i++) {
    try {
      ready = (await fetch(`${url}/__requests`, { signal: AbortSignal.timeout(5000) })).ok;
    } catch {}
    if (!ready) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!ready) {
    await api("DELETE", `/v1/sandboxes/${encodeURIComponent(id)}`);
    throw new Error("the scripted model sandbox never answered on its public port");
  }
  return {
    url,
    requests: [],
    async close() {
      try {
        const r = await fetch(`${url}/__requests`, { signal: AbortSignal.timeout(10_000) });
        this.requests = await r.json();
      } catch {}
      await api("DELETE", `/v1/sandboxes/${encodeURIComponent(id)}`);
    },
  };
}

// Variants that share a folder (agent-cli's per-agent runs) install it once, not concurrently.
const installs = new Map();
function sharedInstall(job, env) {
  const key = `${job.dir}::${job.spec.install}`;
  if (!installs.has(key)) installs.set(key, sh(job.spec.install, job.dir, env, 600_000));
  return installs.get(key);
}

async function runJob(job) {
  const id = `${job.section}/${job.name}/${job.lang}`;
  const logDir = join(ROOT, "results", "logs", job.section);
  mkdirSync(logDir, { recursive: true });
  const trackFile = join(TRACK_DIR, `${job.section}-${job.name}-${job.lang}-${process.pid}-${Date.now()}.jsonl`);
  trackFiles.set(trackFile, Date.now());
  // Which template names exist before the recipe runs: those are never deleted by the cleanup.
  const names = await templateNames();
  if (names) appendFileSync(trackFile, `${JSON.stringify({ kind: "pre-templates", id: "pre-templates", names, at: Date.now() })}\n`);
  // No BlinkVM key during installs, and no model keys or model URLs at all: the runner supplies the scripted model.
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !STRIPPED_ENV.test(k)));
  const plain = { ...baseEnv, FORCE_COLOR: "0", NO_COLOR: "1", PYTHONUNBUFFERED: "1", ...(job.recipe.env ?? {}), ...(job.spec.env ?? {}) };
  const env = {
    ...plain,
    // `envFromKey` names variables that should hold the BlinkVM key, for code written against another SDK's variable.
    ...Object.fromEntries((job.recipe.envFromKey ?? []).map((k) => [k, KEY])),
    BLINK_SANDBOX_API_KEY: KEY,
    COOKBOOK_TRACK_FILE: trackFile,
    // A file URL has no spaces, so it survives NODE_OPTIONS being split on spaces.
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${pathToFileURL(join(ROOT, "tests", "track", "node.mjs")).href}`].filter(Boolean).join(" "),
    PYTHONPATH: [join(ROOT, "tests", "track"), process.env.PYTHONPATH].filter(Boolean).join(":"),
  };
  const problems = [];
  let mock;
  const model = job.spec.model ?? job.recipe.model;
  if (model) {
    const script = job.spec.mock ?? job.recipe.mock ?? [{ text: "Done." }];
    try {
      const lifetime = Math.min(1800, (job.spec.timeout ?? job.recipe.timeout ?? 300) + 300);
      const requireImages = Boolean(job.spec.requireScreenshots ?? job.recipe.requireScreenshots);
      const inSandbox = (job.spec.modelReach ?? job.recipe.modelReach) === "sandbox";
      // The public stand-in can't check screenshots, so a recipe can't ask for both.
      if (inSandbox && requireImages) throw new Error('requireScreenshots needs the model on the host, not "modelReach": "sandbox"');
      mock = inSandbox ? await startPublicMock(script, trackFile, lifetime) : await startMockModel(script, { requireImages });
    } catch (e) {
      problems.push(String(e.message ?? e));
    }
    if (mock)
      Object.assign(env, {
        ANTHROPIC_BASE_URL: mock.url,
        ANTHROPIC_API_KEY: "sk-ant-cookbook-ci-fixed-reply",
        OPENAI_BASE_URL: `${mock.url}/v1`,
        OPENAI_API_KEY: "sk-cookbook-ci-fixed-reply",
      });
  }
  const started = Date.now();
  let install = { code: 0, output: "" };
  // A uv script installs its dependencies on first run. Do that first, untimed, after any other install step (the
  // MCP recipe's Python client also installs the Node server), so the measured run time means what the pages say:
  // how long the program takes once it is installed.
  const uvSync =
    /^uv run\b/.test(job.spec.run) && runtimeOf(job.recipe, job.lang) === "python"
      ? `uv sync --quiet --script ${job.spec.main ?? "main.py"}`
      : null;
  const installCmd = [job.spec.install, uvSync].filter(Boolean).join(" && ") || null;
  if (installCmd && !problems.length) install = await sharedInstall({ ...job, spec: { ...job.spec, install: installCmd } }, plain);
  const installSeconds = (Date.now() - started) / 1000;
  const runStarted = Date.now();
  let res = { code: install.code, output: "" };
  if (install.code === 0 && !problems.length) {
    res = await sh(job.spec.run, job.dir, env, (job.spec.timeout ?? job.recipe.timeout ?? 300) * 1000);
  }
  const ended = Date.now();
  await mock?.close?.();

  const tracked = readTracked(trackFile);
  const leftovers = await cleanUp(tracked, { since: started });
  const known = new Set(tracked.filter((t) => t.kind !== "marker" && t.kind !== "pre-templates").map((t) => t.id));
  const untracked = [...new Set([...res.output.matchAll(ID_IN_OUTPUT)].map((m) => m[1] ?? m[2]))].filter((x) => x && !known.has(x));
  res.output = redactOutput(res.output);
  install.output = redactOutput(install.output);
  const patterns = [...(job.recipe.expect ?? []), ...(job.spec.expect ?? [])];
  const missing = patterns.filter((p) => !new RegExp(p, "m").test(res.output));
  const modelCalls = mock?.requests.length ?? 0;
  const toolResults = (mock?.requests ?? []).flatMap((r) => r.toolResults ?? []).join("\n");
  const missingToolResults = (job.recipe.expectToolResult ?? []).filter((p) => !new RegExp(p, "m").test(toolResults));
  if (install.code !== 0) problems.push(`install failed (exit ${install.code})`);
  else if (res.code !== 0) problems.push(`exit ${res.code}`);
  if (missing.length) problems.push(`output did not match: ${missing.map((p) => JSON.stringify(p)).join(", ")}`);
  if (model && mock && modelCalls === 0) problems.push("never called the model");
  if (mock?.rejected?.length) problems.push(`the model refused ${mock.rejected.length} request(s) whose computer-use calls had a missing, extra or invalid screenshot reply`);
  if (missingToolResults.length)
    problems.push(`the model never received a tool result matching ${missingToolResults.map((p) => JSON.stringify(p)).join(", ")}`);
  if (leftovers.length) problems.push(`left behind: ${leftovers.join("; ")}`);
  if (untracked.length) problems.push(`printed sandbox ids the tracker never saw, so cleanup is unproven: ${untracked.join(", ")}`);
  const ownSandboxes = tracked.filter((t) => t.kind === "sandbox" && !t.runner).length;
  // Workflow recipes (10-ci-runners) make no sandbox: their checks run on the CI machine itself.
  if (res.code === 0 && ownSandboxes === 0 && job.lang !== "yaml" && !(job.recipe.noSandbox || job.spec.noSandbox))
    problems.push("the tracker saw no sandbox created, so cleanup is unproven");
  // The runner's own scripted-model sandbox is cleaned up the same way but is not part of the recipe's count or cost.
  const sandboxes = tracked.filter((t) => t.kind === "sandbox" && !t.runner);
  // An upper bound: each sandbox counted from its create to the end of the recipe, at the 2 vCPU, 2 GiB price.
  const sandboxSeconds = sandboxes.reduce((s, t) => s + Math.max(1, (ended - (t.at ?? runStarted)) / 1000), 0);
  writeFileSync(join(logDir, `${job.name}-${job.lang}.log`), res.output);
  if (install.output) writeFileSync(join(logDir, `${job.name}-${job.lang}.install.log`), install.output);
  return {
    id,
    section: job.section,
    recipe: job.name,
    lang: job.lang,
    ok: problems.length === 0,
    problems,
    exitCode: res.code,
    installSeconds: Math.round(installSeconds * 10) / 10,
    runSeconds: Math.round(((ended - runStarted) / 1000) * 10) / 10,
    sandboxes: sandboxes.length,
    modelCalls,
    costUsdAtMost: Math.round(sandboxSeconds * usdPerSecond(job.recipe.sandboxShape) * 1e6) / 1e6,
    run: RUN_ID,
    revision: REVISION,
    output: res.output.slice(-20_000),
    outputComplete: res.output.length <= 20_000,
    installOutput: install.code !== 0 ? install.output.slice(-8000) : "",
  };
}

async function main() {
  const jobs = discover();
  if (listOnly) {
    for (const j of jobs) console.log(`${j.section}/${j.name} (${j.lang}): ${j.spec.run}`);
    return;
  }
  if (!jobs.length) {
    console.error("No recipes matched.");
    process.exit(2);
  }
  // Recipes marked "serial" (template builds, big bursts) run one at a time after the rest, so they never compete
  // with each other for the team's vCPU quota.
  const parallel = jobs.filter((j) => !j.recipe.serial);
  const serial = jobs.filter((j) => j.recipe.serial);
  console.log(`Running ${jobs.length} recipe runs (${parallel.length} up to ${concurrency} at a time, ${serial.length} one at a time) against ${API}`);
  const results = [];
  const inFlight = new Set();
  const runQueue = async (queue, width) => {
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(width, queue.length) }, async () => {
        while (!stopping && next < queue.length) {
          const p = runJob(queue[next++]);
          inFlight.add(p);
          try {
            await report(await p);
          } finally {
            inFlight.delete(p);
          }
        }
      }),
    );
  };
  const report = async (r) => {
    results.push(r);
    console.log(
      `${r.ok ? "PASS" : "FAIL"} ${r.id} ${r.runSeconds}s, ${r.sandboxes} sandbox(es), ≤ $${r.costUsdAtMost}` +
        (r.modelCalls ? `, ${r.modelCalls} scripted model replies` : ""),
    );
    if (show && r.ok) console.log(r.output.replace(/^/gm, "    | "));
    if (!r.ok) {
      console.log(`  ${r.problems.join("\n  ")}`);
      if (r.installOutput) console.log(r.installOutput.slice(-3000).replace(/^/gm, "    install | "));
      console.log(r.output.slice(-4000).replace(/^/gm, "    | "));
    }
  };
  // On cancel (CI sends SIGINT/SIGTERM), stop every recipe's process group and delete what they made so far.
  const stop = async (signal) => {
    stopping = true;
    const killAll = () => {
      for (const pid of children) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {}
      }
    };
    killAll();
    console.error(`[runner] ${signal}: stopping; waiting for running recipes to end, then deleting what they created`);
    // Each running job ends quickly once its process group is gone, and runs its own cleanup on the way out.
    const deadline = Date.now() + 60_000;
    while (inFlight.size && Date.now() < deadline) {
      killAll();
      await Promise.race([Promise.allSettled([...inFlight]), new Promise((r) => setTimeout(r, 2000))]);
    }
    for (const [f, since] of trackFiles) await cleanUp(readTracked(f), { since }).catch(() => {});
    process.exit(130);
  };
  process.once("SIGINT", () => stop("SIGINT"));
  process.once("SIGTERM", () => stop("SIGTERM"));
  await runQueue(parallel, concurrency);
  await runQueue(serial, 1);
  if (results.length !== jobs.length) {
    console.error(`[runner] only ${results.length} of ${jobs.length} recipe runs finished`);
    process.exit(1);
  }
  results.sort((a, b) => a.id.localeCompare(b.id));
  mkdirSync(join(ROOT, "results"), { recursive: true });
  const out = join(ROOT, "results", `results${onlySection ? `-${onlySection}` : ""}${filters.length ? "-some" : ""}.json`);
  writeFileSync(out, JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok);
  const table = [
    `### ${results.length - failed.length} of ${results.length} recipe runs passed${onlySection ? ` (${onlySection})` : ""}`,
    "",
    "| Recipe | Language | Result | Run time | Sandboxes | Cost at most |",
    "| --- | --- | --- | --- | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.section}/${r.recipe} | ${r.lang} | ${r.ok ? "pass" : `**fail**: ${r.problems.join("; ").replace(/\|/g, "\\|").slice(0, 300)}`} | ${r.runSeconds} s | ${r.sandboxes} | $${r.costUsdAtMost} |`,
    ),
  ].join("\n");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n`);
  console.log(`\n${table}`);
  process.exit(failed.length ? 1 : 0);
}

// Compare paths, not URLs: a folder name with a space is %20 in the URL.
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
