import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCheck, checkPrompt, drawPrompt, imageFromReply, IMAGE_KEY, libraryKey, libraryRef, svgFromText } from "./studyImage.js";

test("an accepted request becomes a title and a brief", () => {
  const r = parseCheck('{"ok": true, "title": "Human heart", "brief": "Longitudinal section, label four chambers."}');
  assert.deepEqual(r, { ok: true, title: "Human heart", brief: "Longitudinal section, label four chambers.", kind: "picture", key: null });
});

test("the check sorts exact vs picture and gives a safe library key", () => {
  const r = parseCheck('{"ok": true, "title": "Lens", "kind": "exact", "key": "Convex Lens / object at 2F!", "brief": "Ray diagram."}');
  assert.equal(r.kind, "exact");
  assert.equal(r.key, "convex-lens-object-at-2f");
  assert.equal(libraryKey("ab"), null);
  assert.ok(IMAGE_KEY.test(libraryRef("convex-lens-object-at-2f", "svg")));
  assert.ok(!IMAGE_KEY.test("diagramLibrary/../x.svg"));
});

test("SVG from the model is cleaned of anything that could run or load", () => {
  const body = '<rect width="800" height="600" fill="white"/><text x="10" y="20">Lens</text>'.repeat(4);
  const dirty = `Here you go:\n<svg viewBox="0 0 800 600" onload="alert(1)"><script>alert(2)</script><image href="http://x/y.png"/><a href="javascript:alert(3)"><text>x</text></a><foreignObject><div>hi</div></foreignObject><style>@import url(http://x/a.css); .a{fill:url(#g)}</style>${body}<path marker-end="url(#arrow)"/></svg> done`;
  const svg = svgFromText(dirty);
  assert.ok(svg.startsWith("<svg"));
  assert.ok(svg.endsWith("</svg>"));
  for (const bad of ["onload", "<script", "<image", "javascript:", "foreignObject", "@import", "http://x"]) assert.ok(!svg.includes(bad), bad);
  assert.ok(svg.includes('url(#arrow)'));
  assert.ok(svg.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.equal(svgFromText("no drawing here"), null);
});

test("code fences and chatter around the JSON are tolerated", () => {
  assert.equal(parseCheck('```json\n{"ok":true,"title":"Neuron","brief":"Label dendrites."}\n```').ok, true);
});

test("a refusal carries the friendly reason", () => {
  const r = parseCheck('{"ok": false, "reason": "iBuddie only draws study diagrams."}');
  assert.deepEqual(r, { ok: false, reason: "iBuddie only draws study diagrams." });
});

test("malformed or empty replies are never drawn", () => {
  assert.equal(parseCheck("sure, here's a cat").ok, false);
  assert.equal(parseCheck('{"ok": true, "brief": ""}').ok, false);
  assert.equal(parseCheck("").ok, false);
});

test("the check sees subject, exam, the doubt and the request", () => {
  const p = checkPrompt({ prompt: "draw it", subject: "Biology", exam: "NEET", context: "What is a nephron?" });
  assert.match(p, /Subject: Biology\. Exam: NEET\./);
  assert.match(p, /nephron/);
  assert.match(p, /Request: "draw it"/);
});

test("the drawing prompt pins the textbook style", () => {
  const p = drawPrompt("Label the parts of a flower.");
  assert.match(p, /Label the parts of a flower\./);
  assert.match(p, /No people or faces/);
});

test("image bytes are found in either casing", () => {
  assert.deepEqual(imageFromReply({ candidates: [{ content: { parts: [{ text: "x" }, { inlineData: { data: "QUJD", mimeType: "image/png" } }] } }] }), { data: "QUJD", mimeType: "image/png" });
  assert.deepEqual(imageFromReply({ candidates: [{ content: { parts: [{ inline_data: { data: "QUJD", mime_type: "image/jpeg" } }] } }] }), { data: "QUJD", mimeType: "image/jpeg" });
  assert.equal(imageFromReply({ promptFeedback: { blockReason: "SAFETY" } }), null);
});

test("only study-image keys can be viewed", () => {
  assert.ok(IMAGE_KEY.test(`studyImages/abcDEF123456/${"a".repeat(32)}.png`));
  assert.ok(!IMAGE_KEY.test(`lessonVideos/x/${"a".repeat(32)}.png`));
  assert.ok(!IMAGE_KEY.test(`studyImages/../secret/${"a".repeat(32)}.png`));
  assert.ok(!IMAGE_KEY.test("studyImages/abcDEF123456/short.png"));
});
