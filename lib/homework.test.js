// Tests for homework helpers (lib/homework.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  bankExamFor, dueFromDate, homeworkQuestion, questionsForStudent, scoreHomework, homeworkSummary, questionStats, homeworkState,
} from "./homework.js";

const NOW = Date.parse("2026-12-23T06:00:00Z"); // 11:30 IST

test("bankExamFor maps PUC classes to the Boards bank", () => {
  assert.equal(bankExamFor("PUC"), "Boards");
  assert.equal(bankExamFor("JEE"), "JEE");
  assert.equal(bankExamFor(undefined), "NEET");
});

test("dueFromDate is the end of that day in India and must be in range", () => {
  assert.equal(new Date(dueFromDate("2026-12-23", NOW)).toISOString(), "2026-12-23T18:29:59.000Z");
  assert.throws(() => dueFromDate("2026-12-22", NOW), /passed/);
  assert.throws(() => dueFromDate("2027-06-01", NOW), /within/);
  assert.throws(() => dueFromDate("tomorrow", NOW), /Pick a due date/);
});

test("homeworkQuestion keeps valid MCQs only", () => {
  const q = homeworkQuestion({ question: " What? ", options: ["a", "b", "c", "d"], correctIndex: 2, explanation: "because", status: "verified" });
  assert.deepEqual(q, { question: "What?", options: ["a", "b", "c", "d"], correctIndex: 2, explanation: "because" });
  assert.equal(homeworkQuestion({ question: "x", options: ["a", "b"], correctIndex: 5 }), null);
  assert.equal(homeworkQuestion({ question: "", options: ["a", "b"], correctIndex: 0 }), null);
  assert.equal(homeworkQuestion(null), null);
});

test("students never get answers before submitting", () => {
  const out = questionsForStudent([{ question: "Q", options: ["a", "b"], correctIndex: 1, explanation: "e" }]);
  assert.deepEqual(out, [{ question: "Q", options: ["a", "b"] }]);
});

test("scoreHomework scores on the server and treats junk as skipped", () => {
  const qs = [
    { question: "1", options: ["a", "b", "c", "d"], correctIndex: 0 },
    { question: "2", options: ["a", "b", "c", "d"], correctIndex: 3 },
    { question: "3", options: ["a", "b", "c", "d"], correctIndex: 1 },
  ];
  assert.deepEqual(scoreHomework(qs, [0, "3", 9]), { answers: [0, null, null], score: 1, total: 3 });
  assert.deepEqual(scoreHomework(qs, [0, 3, 1, 2]), { answers: [0, 3, 1], score: 3, total: 3 });
  assert.deepEqual(scoreHomework(qs, "nope"), { answers: [null, null, null], score: 0, total: 3 });
});

test("homeworkSummary and questionStats", () => {
  const h = { classId: "c1", title: "T", questions: [{ correctIndex: 0, options: ["a", "b"] }, { correctIndex: 1, options: ["a", "b"] }], dueAt: NOW, createdAt: NOW, submittedCount: 2, scoreSum: 3, totalSum: 4 };
  const s = homeworkSummary("h1", h, 10);
  assert.equal(s.count, 2);
  assert.equal(s.avgPct, 75);
  assert.equal(s.classSize, 10);
  assert.equal(s.questions, undefined);
  const stats = questionStats(h.questions, [{ answers: [0, 1] }, { answers: [1, null] }]);
  assert.deepEqual(stats, [{ answered: 2, correct: 1, correctPct: 50 }, { answered: 1, correct: 1, correctPct: 50 }]);
});

test("homeworkState", () => {
  const h = { dueAt: NOW };
  assert.equal(homeworkState(h, null, NOW - 1), "pending");
  assert.equal(homeworkState(h, null, NOW + 1), "overdue");
  assert.equal(homeworkState(h, { late: false }, NOW + 1), "done");
  assert.equal(homeworkState(h, { late: true }, NOW + 1), "late");
});
