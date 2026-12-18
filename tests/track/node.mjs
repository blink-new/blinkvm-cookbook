// Loaded with `node --import` by tests/run.mjs. Writes one JSON line per sandbox, template, snapshot, volume or secret
// a recipe creates, taken from the create call's own answer, to COOKBOOK_TRACK_FILE. The runner then checks each one
// and deletes whatever the recipe left behind, by that id only. Recipes never see this file; it changes no behavior.
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const file = process.env.COOKBOOK_TRACK_FILE;
let lastStarted;

function record(kind, id, extra = {}) {
  // `started` is when the create call began, so cost counts the time a slow create takes.
  if (!file || !id || typeof id !== "string") return;
  try {
    const started = extra.started ?? lastStarted ?? Date.now();
    appendFileSync(file, `${JSON.stringify({ kind, id, pid: process.pid, at: Date.now(), ...extra, started })}\n`);
  } catch {}
}

/** Records what a create answer names, given the request's method and URL. Shared by the fetch wrapper. */
export function recordAnswer(method, url, body, started) {
  if (method !== "POST" && method !== "PUT") return;
  let path;
  try {
    path = new URL(url).pathname.replace(/\/+$/, "");
  } catch {
    return;
  }
  if (!body || typeof body !== "object") return;
  lastStarted = started;
  const pick = (...keys) => keys.map((k) => body[k]).find((v) => typeof v === "string" && v);
  if (/\/sandboxes$/.test(path) || /\/sandboxes\/[^/]+\/(fork|resume-fork|clone)$/.test(path)) {
    record("sandbox", pick("id", "sandboxId", "sandboxID", "sandbox_id"));
    for (const s of Array.isArray(body.sandboxes) ? body.sandboxes : []) record("sandbox", s?.id ?? s?.sandboxId);
  } else if (/\/sandboxes\/[^/]+\/snapshots?$/.test(path)) {
    record("snapshot", pick("name", "snapshotId", "id"));
  } else if (/\/templates(\/[^/]+\/builds?)?$/.test(path)) {
    record("template", pick("templateId", "templateID", "id", "name"));
    record("sandbox", pick("buildSandboxId"));
  } else if (/\/volumes$/.test(path)) {
    record("volume", pick("name", "id", "volumeId")); // volumes are deleted by name
  } else if (/\/secrets(\/[^/]+)?$/.test(path)) {
    record("secret", pick("name", "id"));
  }
}

// 1. fetch: REST recipes, and SDKs built on fetch.
if (file && typeof globalThis.fetch === "function") {
  const original = globalThis.fetch;
  globalThis.fetch = async function trackedFetch(input, init) {
    const started = Date.now();
    const res = await original.call(this, input, init);
    try {
      const method = (init?.method ?? (typeof input === "object" && input?.method) ?? "GET").toUpperCase();
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      if ((method === "POST" || method === "PUT") && res.ok && /json/.test(res.headers.get("content-type") ?? "")) {
        res
          .clone()
          .json()
          .then((b) => recordAnswer(method, url, b, started))
          .catch(() => {});
      }
    } catch {}
    return res;
  };
}

// 2. The BlinkVM SDK, which talks over node:https by default. Patch every copy installed for this recipe.
function sdkCopies(dir) {
  const found = new Set();
  try {
    found.add(createRequire(join(dir, "noop.js")).resolve("@blinkdotnew/blinkvm"));
  } catch {}
  // Copies nested under other packages (an adapter with its own version).
  const walk = (nm, depth) => {
    if (depth > 3 || !existsSync(nm)) return;
    for (const e of readdirSync(nm, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      if (e.name.startsWith("@")) {
        for (const s of readdirSync(join(nm, e.name), { withFileTypes: true })) {
          const pkg = join(nm, e.name, s.name);
          if (e.name === "@blinkdotnew" && s.name === "blinkvm") {
            try {
              found.add(createRequire(join(pkg, "..", "noop.js")).resolve("@blinkdotnew/blinkvm"));
            } catch {}
          }
          walk(join(pkg, "node_modules"), depth + 1);
        }
      } else walk(join(nm, e.name, "node_modules"), depth + 1);
    }
  };
  walk(join(dir, "node_modules"), 0);
  return [...found];
}

function wrapStatic(cls, name, onResult) {
  const fn = cls?.[name];
  if (typeof fn !== "function" || fn.__cookbookTracked) return;
  const wrapped = async function (...args) {
    const started = Date.now();
    const out = await fn.apply(this, args);
    try {
      lastStarted = started;
      onResult(out, args);
    } catch {}
    return out;
  };
  wrapped.__cookbookTracked = true;
  cls[name] = wrapped;
}

function wrapProto(cls, name, onResult) {
  if (cls?.prototype) wrapStatic(cls.prototype, name, onResult);
}

if (file) {
  for (const entry of sdkCopies(process.cwd())) {
    try {
      const sdk = await import(pathToFileURL(entry).href);
      const sbxId = (s) => record("sandbox", s?.sandboxId ?? s?.id);
      for (const cls of [sdk.Sandbox, sdk.AsyncSandbox].filter(Boolean)) {
        wrapStatic(cls, "create", sbxId);
        wrapStatic(cls, "fork", sbxId);
        wrapProto(cls, "fork", sbxId);
        wrapStatic(cls, "createSnapshot", (s) => record("snapshot", s?.snapshotId ?? s?.name ?? s?.id));
        wrapProto(cls, "createSnapshot", (s) => record("snapshot", s?.snapshotId ?? s?.name ?? s?.id));
      }
      // The native client: create, run (one-shot), and a handle's fork and snapshot.
      wrapProto(sdk.SandboxClient, "create", (s) => record("sandbox", s?.id));
      wrapProto(sdk.SandboxClient, "run", (r) => record("sandbox", r?.sandboxId));
      wrapProto(sdk.NativeSandbox, "fork", (s) => record("sandbox", s?.id));
      wrapProto(sdk.NativeSandbox, "snapshot", (s) => record("snapshot", s?.name ?? s?.id));
      wrapStatic(sdk.Template, "build", (b) => {
        record("template", b?.templateId ?? b?.name);
        record("sandbox", b?.buildSandboxId);
      });
      wrapStatic(sdk.Secret, "create", (s, args) => record("secret", s?.name ?? s?.secretId ?? args?.[0]));
      wrapStatic(sdk.Volume, "create", (v) => record("volume", v?.name ?? v?.volumeId ?? v?.id));
    } catch {}
  }
}
