import { test } from "node:test";
import assert from "node:assert/strict";
import { posterKey, cleanPosterMeta, livePoster } from "./poster.js";

test("posterKey picks the extension from the image type", () => {
  assert.equal(posterKey("abc", "image/webp"), "posters/abc.webp");
  assert.equal(posterKey("abc", "image/jpeg"), "posters/abc.jpg");
  assert.throws(() => posterKey("abc", "image/gif"), /JPG, PNG or WebP/);
});

test("cleanPosterMeta checks the size and shape", () => {
  assert.deepEqual(cleanPosterMeta({ width: 1080, height: 1350, alt: "  Happy New Year  " }), { width: 1080, height: 1350, alt: "Happy New Year" });
  assert.throws(() => cleanPosterMeta({ width: 0, height: 10 }), /size is missing/);
  assert.throws(() => cleanPosterMeta({ width: 100, height: 400 }), /too tall or too wide/);
  assert.equal(cleanPosterMeta({ width: 10, height: 10, alt: "x".repeat(300) }).alt.length, 140);
});

test("livePoster is the newest active poster", () => {
  const list = [
    { id: "a", active: true, ref: "r2://a", createdAt: 1 },
    { id: "b", active: false, ref: "r2://b", createdAt: 3 },
    { id: "c", active: true, ref: "r2://c", createdAt: 2 },
  ];
  assert.equal(livePoster(list).id, "c");
  assert.equal(livePoster([{ id: "x", active: false, ref: "r2://x" }]), null);
  assert.equal(livePoster(), null);
});
