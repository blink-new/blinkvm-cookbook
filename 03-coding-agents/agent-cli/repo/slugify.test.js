import assert from "node:assert/strict";
import { test } from "node:test";
import { slugify } from "./slugify.js";

test("joins lower-case words with dashes", () => {
  assert.equal(slugify("Hello World"), "hello-world");
});

test("drops punctuation and extra spaces", () => {
  assert.equal(slugify("  Hello,  World! "), "hello-world");
});
