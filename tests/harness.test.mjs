// Offline tests for the test harness itself: no BlinkVM key, no network, no sandboxes.
//   node --test tests/harness.test.mjs
// They pin the failure cases reviews found: screenshots that aren't images, cleanup that can't prove deletion,
// selectors that would start the wrong runs, workflow checks a comment or an `echo` could satisfy, and measurements
// that mix runs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { deflateSync } from "node:zlib";

const ROOT = resolve(new URL("..", import.meta.url).pathname);
const scratch = mkdtempSync(join(tmpdir(), "cookbook-harness-"));
process.env.BLINK_SANDBOX_API_KEY = "test-key-not-real";
process.env.COOKBOOK_WAIT_SCALE = "0";
process.env.COOKBOOK_TRACK_DIR = join(scratch, "track");
const { isDecodablePng, resultsWithoutImages } = await import("./mock-llm.mjs");
const { cleanUp } = await import("./run.mjs");
const { measureChoices } = await import("../scripts/build.mjs");

// --- Screenshots ---------------------------------------------------------------------------------------------

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function png(width = 32, height = 16) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc(height * (width * 3 + 1), 7);
  for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0; // filter type per row
  return Buffer.concat([SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("only a whole, decodable PNG counts as a screenshot", () => {
  const good = png();
  assert.equal(isDecodablePng(good), true);
  assert.equal(isDecodablePng(Buffer.concat([SIG, Buffer.alloc(1016)])), false, "signature then zeros");
  assert.equal(isDecodablePng(good.subarray(0, good.length - 20)), false, "truncated");
  assert.equal(isDecodablePng(Buffer.alloc(2048)), false, "zeros");
  const bad = Buffer.from(good);
  bad[bad.length - 30] ^= 0xff; // corrupt the image data: its CRC no longer matches
  assert.equal(isDecodablePng(bad), false, "corrupted IDAT");
});

test("both model protocols reject screenshot results that aren't real PNGs in the right wrapper", () => {
  const b64 = png().toString("base64");
  const zeros = Buffer.alloc(2048).toString("base64");
  const claude = (block) => ({
    messages: [
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "computer", input: { action: "screenshot" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [block] }] },
    ],
  });
  const image = (data, media_type = "image/png") => ({ type: "image", source: { type: "base64", media_type, data } });
  assert.equal(resultsWithoutImages("anthropic", claude(image(b64))), 0);
  assert.equal(resultsWithoutImages("anthropic", claude(image(zeros))), 1);
  assert.equal(resultsWithoutImages("anthropic", claude(image(b64, "image/jpeg"))), 1);
  assert.equal(resultsWithoutImages("anthropic", claude({ type: "text", text: "done" })), 1);
  const openai = (output) => ({ input: [{ type: "computer_call_output", call_id: "c1", output }] });
  assert.equal(resultsWithoutImages("responses", openai({ type: "computer_screenshot", image_url: `data:image/png;base64,${b64}` })), 0);
  assert.equal(resultsWithoutImages("responses", openai({ type: "computer_screenshot", image_url: `data:image/png;base64,${zeros}` })), 1);
  assert.equal(resultsWithoutImages("responses", openai({ type: "input_text", text: "ok" })), 1);
  assert.equal(resultsWithoutImages("responses", openai({ type: "computer_screenshot", image_url: "" })), 1);
});

// --- Cleanup -------------------------------------------------------------------------------------------------

/** Replaces fetch with `route(method, path)` → { status, body } or a thrown error; records every call. */
function stubFetch(route) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    calls.push(`${method} ${u.pathname}${u.search}`);
    const r = route(method, u.pathname, u.searchParams);
    if (r instanceof Error) throw r;
    return new Response(r.body === undefined || r.status === 204 ? null : JSON.stringify(r.body), { status: r.status });
  };
  return calls;
}
const listing = (id) => ({ status: 200, body: { sandboxes: [{ id, labels: { cookbookMarker: "m1" } }] } });

test("a lost scripted-model create whose sandbox can't be deleted fails cleanup", async () => {
  stubFetch((m, p) => (p === "/v1/sandboxes" ? listing("sbx_lost") : m === "GET" ? { status: 200, body: { status: "running" } } : { status: 403 }));
  const left = await cleanUp([{ kind: "marker", id: "m1" }]);
  assert.equal(left.length, 1);
  assert.match(left[0], /sbx_lost.*delete FAILED: HTTP 403/);
});

test("a network failure on delete never counts as deleted", async () => {
  stubFetch((m, p) => (p === "/v1/sandboxes" ? listing("sbx_lost") : m === "GET" ? { status: 200, body: { status: "running" } } : new Error("socket hang up")));
  const left = await cleanUp([{ kind: "marker", id: "m1" }]);
  assert.match(left.join("\n"), /delete FAILED: HTTP 0/);
});

test("a marker lookup that can't be read is reported, not taken as nothing left", async () => {
  stubFetch(() => ({ status: 503 }));
  const left = await cleanUp([{ kind: "marker", id: "m1" }]);
  assert.match(left.join("\n"), /marker m1: lookup failed \(HTTP 503\)/);
});

test("a marker whose create answered is checked by its id, with no list call", async () => {
  const calls = stubFetch((m, p) => (p === "/v1/sandboxes/sbx_ok" ? { status: 404 } : { status: 500 }));
  const left = await cleanUp([
    { kind: "marker", id: "m1" },
    { kind: "sandbox", id: "sbx_ok", created: true, runner: true, marker: "m1" },
  ]);
  assert.deepEqual(left, []);
  assert.ok(!calls.some((c) => c.startsWith("GET /v1/sandboxes?")), calls.join(", "));
});

test("a busy volume is retried and confirmed gone; a delete that answers but doesn't happen fails", async () => {
  let deletes = 0;
  stubFetch((m, p) => {
    if (m === "DELETE") return ++deletes < 3 ? { status: 409 } : { status: 204 };
    return deletes >= 3 ? { status: 404 } : { status: 200, body: { name: "v1" } };
  });
  const left = await cleanUp([{ kind: "volume", id: "v1", created: true }]);
  assert.deepEqual(left, ["volume v1 (deleted)"]);
  stubFetch((m) => (m === "DELETE" ? { status: 204 } : { status: 200, body: { name: "v2" } }));
  assert.deepEqual(await cleanUp([{ kind: "volume", id: "v2", created: true }]), ["volume v2 (delete answered but it still exists)"]);
});

test("a template that existed before the run is never deleted", async () => {
  const calls = stubFetch((m) => (m === "GET" ? { status: 200, body: { name: "t1", createdAt: Date.now(), buildSandboxId: "b1" } } : { status: 204 }));
  const left = await cleanUp(
    [
      { kind: "pre-templates", id: "pre-templates", names: ["t1"] },
      { kind: "template", id: "t1", created: false, buildSandboxId: "b1" },
    ],
    { since: Date.now() - 1000 },
  );
  assert.match(left.join("\n"), /template t1 still exists \(not deleted/);
  assert.ok(!calls.some((c) => c.startsWith("DELETE")), calls.join(", "));
});

// --- Selectors -----------------------------------------------------------------------------------------------

test("malformed recipe selectors are refused before anything runs", () => {
  const list = (sel) => spawnSync(process.execPath, ["tests/run.mjs", "--list", sel], { cwd: ROOT, encoding: "utf8", env: { ...process.env } });
  for (const sel of ["agent-cli:", "agent-cli:claude-python:typo", ":x", "computer"]) assert.equal(list(sel).status, 2, sel);
  const one = list("agent-cli:claude-python");
  assert.equal(one.status, 0);
  assert.deepEqual(one.stdout.trim().split("\n"), ["03-coding-agents/agent-cli (claude-python): uv run --quiet main.py"]);
});

// --- Workflow checks -----------------------------------------------------------------------------------------

const labels = join(scratch, "labels.json");
writeFileSync(labels, JSON.stringify({ labels: { "linux-x64": { 2: "blink", 4: "blink-4vcpu" } } }));
function checkWorkflow(yaml, ...flags) {
  const repo = mkdtempSync(join(scratch, "repo-"));
  mkdirSync(join(repo, ".github", "workflows"), { recursive: true });
  writeFileSync(join(repo, ".github", "workflows", "ci.yml"), yaml);
  return spawnSync("uv", ["run", "--quiet", join(ROOT, "tests", "check_workflow.py"), ".github/workflows/ci.yml", ...flags], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, BLINKVM_LABELS_FILE: labels },
  });
}
const workflow = (steps, on = "push:\n  pull_request:") =>
  `name: CI\non:\n  ${on}\njobs:\n  test:\n    runs-on: blink\n    steps:\n      - uses: actions/checkout@v7\n${steps}`;

test("the workflow check runs the job's own commands and fails when a step fails", () => {
  const ok = checkWorkflow(workflow("      - run: node -e \"console.log('step ran')\"\n"), "--on", "push", "--exec", "test");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^step ran$/m);
  const failing = checkWorkflow(workflow("      - run: exit 3\n"), "--exec", "test");
  assert.equal(failing.status, 1);
  assert.match(failing.stderr, /step 2 failed \(exit 3\)/);
});

test("an echo, a comment or a missing trigger can't satisfy the workflow check", () => {
  const flags = ["--run", "npm test"];
  assert.equal(checkWorkflow(workflow("      - run: npm test\n"), ...flags).status, 0);
  assert.equal(checkWorkflow(workflow("      - run: echo npm test\n"), ...flags).status, 1);
  assert.equal(checkWorkflow(workflow("      - run: |\n          # npm test\n          npm ci\n"), ...flags).status, 1);
  assert.equal(checkWorkflow(workflow("      - run: npm test\n", "pull_request:"), "--on", "push").status, 1);
  assert.equal(checkWorkflow("name: CI\non: push\njobs:\n  test:\n    runs-on: blink\n").status, 1, "a job with no steps");
});

// --- Measurements --------------------------------------------------------------------------------------------

test("measurements come from one complete, passing run, never a mix of runs", () => {
  const r = { slug: "demo", dir: join(ROOT, "99-test", "demo"), languages: { typescript: { run: "node index.ts" }, python: { run: "uv run main.py" } } };
  const sections = [{ id: "99-test", recipes: [r] }];
  const row = (run, lang, ok = true) => ({ section: "99-test", recipe: "demo", lang, ok, run, runSeconds: 1, costUsdAtMost: 0.1, sandboxes: 1, output: `${run} ${lang}`, outputComplete: true });
  const file = (name, rows) => {
    const p = join(scratch, name);
    writeFileSync(p, JSON.stringify(rows));
    return p;
  };
  const older = file("a.json", [row("2026-12-18T01:00:00Z-1", "typescript")]);
  const newer = file("b.json", [row("2026-12-18T02:00:00Z-2", "python")]);
  assert.equal(measureChoices([older, newer], sections)[0].why, "no single run covers every variant");
  const failed = file("c.json", [row("2026-12-18T03:00:00Z-3", "typescript"), row("2026-12-18T03:00:00Z-3", "python", false)]);
  assert.equal(measureChoices([older, newer, failed], sections)[0].why, "its newest complete run failed");
  const good = file("d.json", [row("2026-12-18T00:30:00Z-4", "typescript"), row("2026-12-18T00:30:00Z-4", "python")]);
  const pick = measureChoices([good, older, newer], sections)[0];
  assert.deepEqual(pick.rows.map((x) => x.output), ["2026-12-18T00:30:00Z-4 typescript", "2026-12-18T00:30:00Z-4 python"]);
});
