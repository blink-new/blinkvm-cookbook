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
for (const f of files) left = left.concat(await cleanUp(readTracked(f)));
console.log(left.length ? `Left behind, now handled: ${left.join("; ")}` : `Nothing left behind (${files.length} track file(s) checked).`);
process.exit(left.length ? 1 : 0);
