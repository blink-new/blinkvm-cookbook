#!/usr/bin/env node
// `node tests/cleanup.mjs <track file>` checks every sandbox, template, volume and secret recorded in a track file
// (see tests/track/) and deletes whatever is left, by those ids only. Exits 1 if it had to delete anything.
import { cleanUp, readTracked } from "./run.mjs";

const left = await cleanUp(readTracked(process.argv[2]));
console.log(left.length ? `Deleted what was left: ${left.join("; ")}` : "Nothing was left behind.");
process.exit(left.length ? 1 : 0);
