#!/usr/bin/env node
// `node tests/cleanup.mjs <track file or folder>...` checks every sandbox, template, volume and secret recorded in
// track files (see tests/track/) and deletes whatever is left, by those ids only. CI runs it on the runner's track
// folder after every job, even a cancelled one. Exits 1 if anything was left behind.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanUp, readTracked } from "./run.mjs";

const files = process.argv
  .slice(2)
  .filter((p) => existsSync(p))
  .flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith(".jsonl")).map((f) => join(p, f)) : [p]));
let left = [];
// A track file's own first record is the cutoff: a template first created before it is never deleted.
for (const f of files) {
  const tracked = readTracked(f).filter((t) => t.kind !== "marker");
  const since = Math.min(...tracked.map((t) => t.at ?? Number.POSITIVE_INFINITY));
  left = left.concat(await cleanUp(tracked, { since: Number.isFinite(since) ? since : Number.POSITIVE_INFINITY }));
}
console.log(left.length ? `Left behind, now handled: ${left.join("; ")}` : `Nothing left behind (${files.length} track file(s) checked).`);
process.exit(left.length ? 1 : 0);
