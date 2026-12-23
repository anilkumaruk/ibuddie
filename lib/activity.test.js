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

import { weakAreas, inactiveRows, activityLabel, recordLimitHit } from "./activity.js";

test("weakAreas: lowest chapters under 70%, most-missed topics, last scores", () => {
  const r = [
    { subject: "Physics", chapter: "Electrostatics", score: 3, total: 10, wrongTopics: ["Coulomb", "Field"], ts: 5 },
    { subject: "Physics", chapter: "Electrostatics", score: 5, total: 10, wrongTopics: ["Coulomb"], ts: 4 },
    { subject: "Physics", chapter: "Optics", score: 9, total: 10, ts: 3 },
    { subject: "Physics", score: 6, total: 10, wrongTopics: ["Coulomb", "Lenses"], ts: 6 },
    { subject: "Physics", chapter: "Waves", score: 6, total: 10, ts: 2 },
    { total: 0, ts: 9 },
  ];
  const w = weakAreas(r);
  assert.deepEqual(w.weakChapters.map((c) => [c.chapter, c.pct, c.tests]), [["Electrostatics", 40, 2], ["Waves", 60, 1]]);
  assert.deepEqual(w.wrongTopics[0], { topic: "Coulomb", n: 3 });
  assert.equal(w.recent[0].score, 6);
  assert.equal(w.tests, 5);
  assert.deepEqual(weakAreas([]), { weakChapters: [], wrongTopics: [], recent: [], tests: 0 });
});

test("inactiveRows: signed-in, not disabled, within the window, newest first", () => {
  const day = 86400000, now = 100 * day;
  const rows = [
    { uid: "a", method: "Google", lastSeenAt: now - 8 * day },
    { uid: "b", method: "Google", lastSeenAt: now - 2 * day },
    { uid: "c", method: "Guest", lastSeenAt: now - 9 * day },
    { uid: "d", method: "Phone", lastSeenAt: now - 61 * day },
    { uid: "e", method: "Phone", lastSeenAt: now - 7.5 * day },
    { uid: "f", method: "Phone", lastSeenAt: now - 10 * day, disabled: true },
  ];
  assert.deepEqual(inactiveRows(rows, { now }).map((r) => r.uid), ["e", "a"]);
});

test("limit hits: label, counter doc and timeline event", async () => {
  assert.equal(activityLabel("limit_fastDoubt"), "Hit the limit: iBuddie Spark doubts");
  assert.equal(activityLabel("limit_bankPractice"), "Hit the limit: daily bank questions");
  assert.equal(activityLabel("pyq"), "PYQ practice");
  const writes = [];
  const store = {};
  const db = {
    collection: (c) => ({ doc: (id) => ({ c, id, set: async (v, o) => writes.push([c, id, v, o]) }) }),
    runTransaction: async (fn) => fn({ get: async (ref) => ({ exists: Boolean(store[ref.id]), data: () => store[ref.id] }), set: (ref, v) => { store[ref.id] = v; } }),
  };
  await recordLimitHit(db, (n) => ({ inc: n }), "u1", "fastDoubt");
  assert.deepEqual(writes[0].slice(0, 2), ["limitHits", "u1"]);
  assert.deepEqual(writes[0][2].features, { fastDoubt: { inc: 1 } });
  assert.equal(store.u1.events[0].what, "limit_fastDoubt");
});
