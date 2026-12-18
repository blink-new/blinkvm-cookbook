// Loaded with `node --import` by tests/run.mjs. Writes one JSON line per sandbox, template, snapshot, volume or secret
// a recipe creates, taken from the create call's own answer, to COOKBOOK_TRACK_FILE. The runner then checks each one
// and deletes whatever the recipe left behind, by that id only. Recipes never see this file; it changes no behavior.
//
// Only answers from the BlinkVM API host count (BLINK_SANDBOX_URL, default https://api.blinkvm.dev). A record says
// `created: true` only when the answer proves the call made something new (a sandbox create, or HTTP 201); anything
// else (a template rebuild, a secret overwrite) is `created: false`, which the runner checks but never deletes.
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const file = process.env.COOKBOOK_TRACK_FILE;
const apiHost = (() => {
  try {
    return new URL(process.env.BLINK_SANDBOX_URL ?? process.env.BLINKVM_API_URL ?? "https://api.blinkvm.dev").host;
  } catch {
    return "api.blinkvm.dev";
  }
})();
let lastStarted;

function record(kind, id, { created = false, started, buildSandboxId } = {}) {
  // `started` is when the create call began, so cost counts the time a slow create takes.
  if (!file || !id || typeof id !== "string") return;
  try {
    const at = Date.now();
    const line = { kind, id, created, pid: process.pid, at, started: started ?? lastStarted ?? at, ...(buildSandboxId ? { buildSandboxId } : {}) };
    appendFileSync(file, `${JSON.stringify(line)}\n`);
  } catch {}
}

/** Records what a create answer from the BlinkVM API names, given the request and the answer's status. */
export function recordAnswer(method, url, status, body, started) {
  if (method !== "POST" && method !== "PUT") return;
  let u;
  try {
    u = new URL(url);
  } catch {
    return;
  }
  if (u.host !== apiHost || !body || typeof body !== "object") return;
  const path = u.pathname.replace(/\/+$/, "");
  const pick = (...keys) => keys.map((k) => body[k]).find((v) => typeof v === "string" && v);
  const isNew = status === 201;
  // The native API (/v1/...) and the compatible API (/sandboxes, /templates at the root).
  // The native API (/v1/...) and the compatible API (/sandboxes, /v2/sandboxes, /templates).
  if (method === "POST" && (/^(\/v[12])?\/sandboxes$/.test(path) || /^\/v1\/sandboxes\/[^/]+\/fork$/.test(path))) {
    record("sandbox", pick("id", "sandboxId", "sandboxID", "sandbox_id"), { created: true, started });
    for (const s of Array.isArray(body.sandboxes) ? body.sandboxes : []) record("sandbox", s?.id ?? s?.sandboxId, { created: true, started });
  } else if (method === "POST" && /^\/v1\/sandboxes\/[^/]+\/snapshots?$/.test(path)) {
    record("snapshot", pick("name", "snapshotId", "id"), { created: isNew, started });
  } else if (method === "POST" && /^(\/v[123])?\/templates$/.test(path)) {
    // 202 means a build started: a new template or a rebuild. The runner proves which from the template's createdAt.
    record("template", pick("name", "templateId", "templateID", "id"), { created: isNew, started, buildSandboxId: pick("buildSandboxId") });
    record("sandbox", pick("buildSandboxId"), { created: true, started });
  } else if (method === "POST" && /^\/v1\/volumes$/.test(path)) {
    record("volume", pick("name", "id", "volumeId"), { created: isNew, started }); // volumes are deleted by name
  } else if (/^\/v1\/secrets(\/[^/]+)?$/.test(path)) {
    record("secret", pick("name", "id"), { created: isNew, started }); // PUT overwrites an existing secret: 200, not 201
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
          .then((b) => recordAnswer(method, url, res.status, b, started))
          .catch(() => {});
      }
    } catch {}
    return res;
  };
}

// 2. SDKs that don't use the global fetch: the BlinkVM SDK (node:https) and the E2B-compatible SDKs, which bring their
// own fetch. Patch every copy installed for this recipe, loading each package's ES module entry, which is the copy a
// recipe's `import` gets.
function packageDirs(dir, name) {
  const found = [];
  const walk = (nm, depth) => {
    if (depth > 4 || !existsSync(nm)) return;
    const pkg = join(nm, ...name.split("/"));
    if (existsSync(join(pkg, "package.json"))) found.push(pkg);
    for (const e of readdirSync(nm, { withFileTypes: true })) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      if (e.name.startsWith("@")) {
        for (const s of readdirSync(join(nm, e.name), { withFileTypes: true }))
          if (s.isDirectory()) walk(join(nm, e.name, s.name, "node_modules"), depth + 1);
      } else walk(join(nm, e.name, "node_modules"), depth + 1);
    }
  };
  for (let d = dir; ; d = join(d, "..")) {
    walk(join(d, "node_modules"), 0);
    if (join(d, "..") === d || found.length) break;
  }
  return [...new Set(found)];
}

/** The file a package's `import` resolves to: exports["."] with the import/node/default conditions, else main. */
function esmEntry(pkgDir) {
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const pick = (e) => {
    if (typeof e === "string") return e;
    if (!e || typeof e !== "object") return null;
    for (const k of ["import", "node", "default"]) if (k in e) return pick(e[k]);
    return null;
  };
  const exp = pkg.exports;
  // Without an exports map, Node's `import` loads `main` (it ignores `module`), so that is the copy to patch.
  const rel = pick(typeof exp === "object" && exp && "." in exp ? exp["."] : exp) ?? pkg.main ?? "index.js";
  return join(pkgDir, rel);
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
  const created = { created: true };
  for (const dir of packageDirs(process.cwd(), "@blinkdotnew/blinkvm")) {
    try {
      const sdk = await import(pathToFileURL(esmEntry(dir)).href);
      const sbxId = (s) => record("sandbox", s?.sandboxId ?? s?.id, created);
      for (const cls of [sdk.Sandbox, sdk.AsyncSandbox].filter(Boolean)) {
        wrapStatic(cls, "create", sbxId);
        wrapStatic(cls, "fork", sbxId);
        wrapProto(cls, "fork", sbxId);
        wrapStatic(cls, "createSnapshot", (s) => record("snapshot", s?.snapshotId ?? s?.name ?? s?.id, created));
        wrapProto(cls, "createSnapshot", (s) => record("snapshot", s?.snapshotId ?? s?.name ?? s?.id, created));
      }
      // The native client: create, run (one-shot), and a handle's fork and snapshot.
      wrapProto(sdk.SandboxClient, "create", (s) => record("sandbox", s?.id, created));
      wrapProto(sdk.SandboxClient, "run", (r) => record("sandbox", r?.sandboxId, created));
      wrapProto(sdk.NativeSandbox, "fork", (s) => record("sandbox", s?.id, created));
      wrapProto(sdk.NativeSandbox, "snapshot", (s) => record("snapshot", s?.name ?? s?.id, created));
      // A build may replace an existing template, and Secret.create may overwrite one: checked, never deleted.
      wrapStatic(sdk.Template, "build", (b) => {
        record("template", b?.name ?? b?.templateId, { buildSandboxId: b?.buildSandboxId });
        record("sandbox", b?.buildSandboxId, created);
      });
      wrapStatic(sdk.Secret, "create", (s, args) => record("secret", s?.name ?? s?.secretId ?? args?.[0]));
      wrapStatic(sdk.Volume, "create", (v) => record("volume", v?.name ?? v?.volumeId ?? v?.id, created));
      // The native client's other creates (client.volumes.create and friends) all go through its json() method.
      wrapProto(sdk.SandboxClient, "json", (out, args) => {
        const [url, opts] = args;
        const method = String(opts?.method ?? (opts?.body !== undefined ? "POST" : "GET")).toUpperCase();
        // json() resolves only on success; a POST create that succeeds made something new.
        // A template build answers 202 for a new template and a rebuild alike, so it stays unproven.
        const href = new URL(String(url), `https://${apiHost}`).href;
        const status = /\/templates(\/|$)/.test(new URL(href).pathname) ? 202 : method === "POST" ? 201 : 200;
        recordAnswer(method, href, status, out, lastStarted);
      });
    } catch {}
  }
  for (const name of ["e2b", "@e2b/code-interpreter", "@e2b/desktop"]) {
    for (const dir of packageDirs(process.cwd(), name)) {
      try {
        const sdk = await import(pathToFileURL(esmEntry(dir)).href);
        for (const cls of [sdk.Sandbox, sdk.default?.Sandbox].filter(Boolean)) {
          wrapStatic(cls, "create", (s) => record("sandbox", s?.sandboxId ?? s?.id, created));
          wrapStatic(cls, "betaCreate", (s) => record("sandbox", s?.sandboxId ?? s?.id, created));
        }
      } catch {}
    }
  }
}
