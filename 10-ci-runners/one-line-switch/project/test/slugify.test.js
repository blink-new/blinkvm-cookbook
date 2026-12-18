import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "../src/slugify.js";

test("lower-cases and joins words with dashes", () => assert.equal(slugify("Hello, World!"), "hello-world"));
test("drops accents", () => assert.equal(slugify("Crème brûlée"), "creme-brulee"));
test("trims leading and trailing dashes", () => assert.equal(slugify("  --Ship it--  "), "ship-it"));
