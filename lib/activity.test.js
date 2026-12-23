import test from "node:test";
import assert from "node:assert/strict";
import { addEvent, recentQuestions, ACTIVITY_CAP, MERGE_MS } from "./activity.js";

test("addEvent merges quick repeats of the same action and caps the list", () => {
  let l = addEvent([], { at: 1000, what: "fastDoubt", inr: 0.05 });
  l = addEvent(l, { at: 2000, what: "fallback", inr: 0.1 });
  assert.equal(l.length, 1);
  assert.equal(l[0].n, 2);
  assert.equal(l[0].inr, 0.15);
  l = addEvent(l, { at: 2000 + MERGE_MS + 1, what: "fastDoubt" });
  assert.equal(l.length, 2);
  l = addEvent(l, { at: 10 ** 9, what: "bankPractice", n: 10 });
  assert.deepEqual(l.at(-1), { at: 10 ** 9, what: "bankPractice", n: 10 });
  for (let i = 0; i < 50; i++) l = addEvent(l, { at: 10 ** 10 + i * 10 ** 7, what: i % 2 ? "pyq" : "mockTest" });
  assert.equal(l.length, ACTIVITY_CAP);
});

test("recentQuestions: the student's messages, newest first", () => {
  const convs = [
    { ts: 500, subject: "physics", messages: [{ role: "user", content: "old q", ts: 100 }, { role: "assistant", content: "a" }, { role: "user", content: "newer", ts: 300, imagePreview: "x" }] },
    { ts: 900, messages: [{ role: "user", content: "no ts" }, { role: "user", content: "  " }] },
  ];
  const r = recentQuestions(convs, 2);
  assert.deepEqual(r.map((q) => q.text), ["no ts", "newer"]);
  assert.equal(r[1].photo, true);
  assert.equal(r[1].subject, "physics");
});
