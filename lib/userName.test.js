import test from "node:test";
import assert from "node:assert/strict";
import { cleanName, NAME_MAX } from "./userName.js";

test("keeps a real name, tidied", () => {
  assert.equal(cleanName("  Priya   Sharma "), "Priya Sharma");
});

test("never uses an email address or phone number as a name", () => {
  assert.equal(cleanName("student@gmail.com"), "");
  assert.equal(cleanName("+919876543210"), "");
  assert.equal(cleanName("98765 43210"), "");
});

test("empty and missing values give an empty name", () => {
  assert.equal(cleanName(""), "");
  assert.equal(cleanName(null), "");
  assert.equal(cleanName(undefined), "");
});

test("caps very long names", () => {
  assert.equal(cleanName("a".repeat(100)).length, NAME_MAX);
});
