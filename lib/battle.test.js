import test from "node:test";
import assert from "node:assert/strict";
import {
  newCode, normalizeBattleCode, answerPoints, judgeAnswer, battleDeadline, botPlan, botTotals,
  decideWinner, optionCounts, leaderboard, battlesLeft, questionStart, boardChanges, rankBoard, prevMonth, isMonth, firstName, CODE_LENGTH, GRACE_MS, REVEAL_MS, BATTLE_SUBJECTS,
} from "./battle.js";
import { EXAM_SUBJECTS } from "./bank.js";

test("codes are 6 unambiguous characters and normalize", () => {
  const c = newCode(() => 0.5);
  assert.equal(c.length, CODE_LENGTH);
  assert.equal(normalizeBattleCode(` ${c.toLowerCase()} `), c);
  assert.equal(normalizeBattleCode("ABC10O"), null); // 0, 1, O aren't used
  assert.equal(normalizeBattleCode("ABC"), null);
});

test("points: 100 for right, up to 100 more for speed, 0 for wrong", () => {
  assert.equal(answerPoints(false, 1000, 15), 0);
  assert.equal(answerPoints(true, 0, 15), 200);
  assert.equal(answerPoints(true, 15000, 15), 100);
  assert.equal(answerPoints(true, 7500, 15), 150);
});

test("judgeAnswer checks order, timing and the key", () => {
  const battle = { status: "live", startAt: 1000, sec: 15, n: 10 };
  const player = { done: 0, lastAt: 0, finished: false };
  const right = judgeAnswer({ battle, player, q: 0, choice: 2, key: 2, now: 4000 });
  assert.equal(right.ok, true);
  assert.equal(right.points, 180);
  assert.equal(judgeAnswer({ battle, player, q: 0, choice: 1, key: 2, now: 4000 }).ok, false);
  assert.equal(judgeAnswer({ battle, player, q: 1, choice: 2, key: 2, now: 4000 }).error, "stale");
  const late = judgeAnswer({ battle, player, q: 0, choice: 2, key: 2, now: 1000 + 15000 + GRACE_MS + 1 });
  assert.equal(late.ok, false);
  assert.equal(late.timely, false);
  // Time counts from the player's previous answer.
  const second = judgeAnswer({ battle, player: { done: 1, lastAt: 20000 }, q: 1, choice: 0, key: 0, now: 21000 });
  assert.equal(second.ok, true);
  assert.ok(judgeAnswer({ battle: { ...battle, status: "done" }, player, q: 0, choice: 0, key: 0, now: 2000 }).error);
});

test("deadline covers every question plus slack", () => {
  assert.equal(battleDeadline({ startAt: 0, n: 10, sec: 15 }), 10 * (15000 + GRACE_MS + REVEAL_MS) + 3000);
});

test("each 1v1 question's clock starts after the reveal pause", () => {
  assert.equal(questionStart({ startAt: 1000 }, { lastAt: 0 }), 1000);
  assert.equal(questionStart({ startAt: 1000 }, { lastAt: 5000 }), 5000 + REVEAL_MS);
});

test("battle subjects match the question bank's", () => {
  assert.deepEqual(BATTLE_SUBJECTS, EXAM_SUBJECTS);
});

test("bot plan is increasing in time and totals add up", () => {
  let i = 0;
  const seq = [0.5, 0.1, 0.9, 0.2, 0.8, 0.3, 0.7];
  const plan = botPlan([0, 1, 2], 15, () => seq[i++ % seq.length]);
  assert.equal(plan.length, 3);
  assert.ok(plan[0].at < plan[1].at && plan[1].at < plan[2].at);
  const t = botTotals(plan);
  assert.equal(t.score, plan.reduce((s, a) => s + a.points, 0));
});

test("winner: score, then correct answers, else draw", () => {
  assert.equal(decideWinner({ a: { score: 300, correct: 2 }, b: { score: 250, correct: 3 } }).winner, "a");
  assert.equal(decideWinner({ a: { score: 300, correct: 2 }, b: { score: 300, correct: 3 } }).winner, "b");
  const d = decideWinner({ a: { score: 300, correct: 2 }, b: { score: 300, correct: 2 } });
  assert.equal(d.draw, true);
  assert.equal(d.winner, null);
});

test("classroom option counts and leaderboard", () => {
  const docs = [
    { uid: "u1", name: "Asha", answers: { 0: { c: 1, ok: true, pts: 180 }, 1: { c: 0, ok: false, pts: 0 } } },
    { uid: "u2", name: "Ravi", answers: { 0: { c: 2, ok: false, pts: 0 } } },
  ];
  assert.deepEqual(optionCounts(docs, 0), [0, 1, 1, 0]);
  const board = leaderboard(docs, { u3: { name: "Zoya" } });
  assert.equal(board[0].uid, "u1");
  assert.equal(board.length, 3); // joined but hasn't answered still shows
});

test("free plan gets 3 battles a day, paid none counted", () => {
  assert.equal(battlesLeft("free", { day: "2026-12-21", count: 1 }, "2026-12-21"), 2);
  assert.equal(battlesLeft("free", { day: "2026-12-20", count: 3 }, "2026-12-21"), 3);
  assert.equal(battlesLeft("free", { day: "2026-12-21", count: 5 }, "2026-12-21"), 0);
  assert.equal(battlesLeft("pro", { day: "2026-12-21", count: 50 }, "2026-12-21"), null);
});

test("leaderboard points: win 3, draw 1, bot battles half", () => {
  const people = { a: { name: "Asha" }, b: { name: "Ravi" } };
  assert.deepEqual(boardChanges(people, { winner: "a", draw: false }).map((c) => [c.uid, c.outcome, c.points]), [["a", "win", 3], ["b", "loss", 0]]);
  assert.deepEqual(boardChanges(people, { winner: null, draw: true }).map((c) => c.points), [1, 1]);
  const bot = { a: { name: "Asha" }, "buddie-bot": { name: "Buddie bot", bot: true } };
  assert.deepEqual(boardChanges(bot, { winner: "a", draw: false }), [{ uid: "a", name: "Asha", outcome: "win", points: 1.5 }]);
});

test("leaderboard order and hiding", () => {
  const rows = [
    { uid: "a", points: 6, wins: 2, battles: 4 },
    { uid: "b", points: 6, wins: 2, battles: 3 },
    { uid: "c", points: 9, wins: 3, battles: 3 },
    { uid: "d", points: 7, wins: 1, battles: 9 },
  ];
  assert.deepEqual(rankBoard(rows).map((r) => r.uid), ["c", "d", "b", "a"]);
  assert.deepEqual(rankBoard(rows, new Set(["c"])).map((r) => [r.uid, r.rank]), [["d", 1], ["b", 2], ["a", 3]]);
});

test("month helpers", () => {
  assert.equal(prevMonth("2027-01"), "2026-12");
  assert.equal(prevMonth("2026-11"), "2026-10");
  assert.equal(isMonth("2026-12"), true);
  assert.equal(isMonth("2026-13"), false);
  assert.equal(firstName("  Anil Kumar "), "Anil");
});
