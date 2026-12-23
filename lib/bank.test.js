import test from "node:test";
import assert from "node:assert/strict";
import {
  bankChapters, findChapter, cleanQuestion, cleanTopicChapter, weightRank, parseJsonArray, parseAnswerLetter,
  checkedStatus, pickIds, addSeen, bankAllowance, publicQuestion, STATUS, MISC_KEY,
} from "./bank.js";

test("bankChapters covers every exam's subjects and chapters", () => {
  const all = bankChapters();
  assert.equal(all.length, 319);
  assert.equal(new Set(all.map((c) => c.base)).size, all.length);
  assert.ok(all.every((c) => /^[A-Za-z]+-[A-Z]{3}-[12]-\d\d$/.test(c.base)));
  assert.ok(!bankChapters({ exam: "NEET" }).some((c) => c.subject === "Mathematics"));
  assert.ok(!bankChapters({ exam: "JEE" }).some((c) => c.subject === "Biology"));
});

test("findChapter locates a chapter in either year", () => {
  const [first] = bankChapters({ exam: "JEE", subject: "Physics" });
  assert.deepEqual(findChapter("Physics", first.chapter), { puc: first.puc, chapter: first.chapter, chKey: first.chKey });
  assert.equal(findChapter("Physics", "Not a chapter"), null);
});

test("cleanQuestion keeps good MCQs and drops broken ones", () => {
  const good = { question: " What is 2+2? ", options: ["3", "4", "5", "6"], correctIndex: 1, explanation: "Add.", topic: "Sums", difficulty: "easy" };
  assert.deepEqual(cleanQuestion(good), { question: "What is 2+2?", options: ["3", "4", "5", "6"], correctIndex: 1, explanation: "Add.", topic: "Sums", difficulty: "Easy" });
  assert.equal(cleanQuestion({ ...good, options: ["3", "4", "5"] }), null);
  assert.equal(cleanQuestion({ ...good, correctIndex: 4 }), null);
  assert.equal(cleanQuestion({ ...good, options: ["4", "4", "5", "6"] }), null);
  assert.equal(cleanQuestion({ ...good, question: "" }), null);
  assert.equal(cleanQuestion({ ...good, solution: "From solution.", explanation: undefined }).explanation, "From solution.");
});

test("cleanTopicChapter and weightRank", () => {
  const c = cleanTopicChapter({ weightage: "High", topics: [{ topic: "Kinematics", why: "w", focus: "f", sampleQuestions: ["a", "b", ""] }, { why: "no name" }] });
  assert.equal(c.weightRank, 3);
  assert.equal(c.topics.length, 1);
  assert.deepEqual(c.topics[0].sampleQuestions, ["a", "b"]);
  assert.equal(cleanTopicChapter({ topics: [] }), null);
  assert.ok(weightRank("8%") > weightRank("High"));
  assert.equal(weightRank("whatever"), 0);
});

test("parseJsonArray salvages complete objects", () => {
  assert.deepEqual(parseJsonArray('Here: [{"a":1},{"a":2}]'), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseJsonArray('[{"a":1},{"a":2,"b":{"c":3}},{"a":'), [{ a: 1 }, { a: 2, b: { c: 3 } }]);
  assert.deepEqual(parseJsonArray("nothing"), []);
});

test("parseAnswerLetter reads the last ANSWER line", () => {
  assert.equal(parseAnswerLetter("Work… so B fits.\nANSWER: C"), 2);
  assert.equal(parseAnswerLetter("ANSWER: A … actually\nANSWER: (d)"), 3);
  assert.equal(parseAnswerLetter("I think it's B"), null);
});

test("checkedStatus needs both models (and the paper key) to agree", () => {
  assert.equal(checkedStatus(1, 1), STATUS.VERIFIED);
  assert.equal(checkedStatus(1, 2), STATUS.NEEDS_REVIEW);
  assert.equal(checkedStatus(1, null), STATUS.NEEDS_REVIEW);
  assert.equal(checkedStatus(1, 1, 2), STATUS.NEEDS_REVIEW);
  assert.equal(checkedStatus(2, 2, 2), STATUS.VERIFIED);
});

function seq() {
  let i = 0;
  return () => ((i = (i * 9301 + 49297) % 233280) / 233280);
}

const index = {
  chapters: {
    "1_01": { puc: "1st", chapter: "A", ids: ["a1", "a2", "a3"] },
    "1_02": { puc: "1st", chapter: "B", ids: ["b1", "b2"] },
    "2_01": { puc: "2nd", chapter: "C", ids: ["c1", "c2", "c3"] },
    [MISC_KEY]: { puc: null, chapter: null, ids: ["m1"] },
  },
};

test("pickIds: one chapter, unseen first", () => {
  const r = pickIds(index, { chKey: "1_01", count: 3, seen: ["a1"], random: seq() });
  assert.equal(r.available, 3);
  assert.equal(r.ids.length, 3);
  assert.equal(r.ids[2], "a1");
});

test("pickIds: full syllabus spreads across chapters and prefers unseen", () => {
  const r = pickIds(index, { count: 4, seen: ["a1", "a2", "a3"], random: seq() });
  assert.equal(r.available, 9);
  assert.equal(new Set(r.ids).size, 4);
  assert.ok(r.ids.every((id) => !id.startsWith("a")));
  const chapters = new Set(r.ids.map((id) => id[0]));
  assert.ok(chapters.size >= 3);
});

test("pickIds: by year leaves the other year and misc out; short pools say so", () => {
  const r = pickIds(index, { puc: "1st", count: 10, random: seq() });
  assert.equal(r.available, 5);
  assert.ok(r.ids.every((id) => id[0] === "a" || id[0] === "b"));
  assert.deepEqual(pickIds({}, { count: 5 }), { ids: [], available: 0 });
});

test("addSeen keeps the newest, without duplicates", () => {
  assert.deepEqual(addSeen(["a", "b", "c"], ["b", "d"], 3), ["c", "b", "d"]);
  assert.deepEqual(addSeen(undefined, ["x"]), ["x"]);
});

test("bankAllowance caps Free only", () => {
  assert.equal(bankAllowance({ id: "free", bankPracticePerDay: 10 }, 4), 6);
  assert.equal(bankAllowance({ id: "free", bankPracticePerDay: 10 }, 12), 0);
  assert.equal(bankAllowance({ id: "pro" }, 500), null);
});

test("publicQuestion hides review fields", () => {
  const q = publicQuestion("q1", { question: "Q", options: ["a", "b", "c", "d"], correctIndex: 2, explanation: "E", status: "verified", check: { answer: 2 }, source: "batch", chapter: "Ch" });
  assert.deepEqual(Object.keys(q).sort(), ["correctIndex", "difficulty", "explanation", "id", "options", "question", "solution", "topic"]);
  assert.equal(q.topic, "Ch");
});

test("parseQuestionText reads pasted questions, multi-line ones included", async () => {
  const { parseQuestionText, QUESTION_TEXT_EXAMPLE } = await import("./bank.js");
  const ex = parseQuestionText(QUESTION_TEXT_EXAMPLE);
  assert.deepEqual(ex.errors, []);
  assert.equal(ex.questions.length, 1);
  assert.equal(ex.questions[0].correctIndex, 0);
  assert.match(ex.questions[0].question, /^Given below are two statements:\nStatement I: .*\nStatement II: /);
  assert.equal(ex.questions[0].difficulty, "Easy");
  assert.equal(ex.questions[0].topic, "Cell organelles");

  const two = parseQuestionText(`1. Unit of force?
(a) Joule
(b) Newton
(c) Watt
(d) Pascal
Ans: b

Q2. Match List-I with List-II
A. Speed  I. m/s²
B. Acceleration  II. m/s
C. Momentum  III. kg m/s
D. Work  IV. J
A) A-II, B-I, C-III, D-IV
B) A-I, B-II, C-III, D-IV
C) A-II, B-I, C-IV, D-III
D) A-III, B-I, C-II, D-IV
Answer: A
Solution: Speed is m/s,
acceleration m/s².`);
  assert.deepEqual(two.errors, []);
  assert.equal(two.questions.length, 2);
  assert.equal(two.questions[0].correctIndex, 1);
  assert.equal(two.questions[0].difficulty, "Medium");
  assert.match(two.questions[1].question, /D\. Work  IV\. J$/);
  assert.equal(two.questions[1].options[0], "A-II, B-I, C-III, D-IV");
  assert.equal(two.questions[1].explanation, "Speed is m/s,\nacceleration m/s².");

  const bad = parseQuestionText("Q1. Only two?\nA) x\nB) y\nAnswer: A\nQ2. No answer\nA) 1\nB) 2\nC) 3\nD) 4");
  assert.equal(bad.questions.length, 0);
  assert.equal(bad.errors.length, 2);
  assert.match(bad.errors[0], /four options/);
  assert.match(bad.errors[1], /Answer/);
});

// ---- twins ----
import { pickTwins, twinRoom, TWIN_CAP } from "./bank.js";

test("pickTwins: one unseen verified twin per real question", () => {
  const a = { paper: "NEET_2026_Physics_50", index: 8 };
  const b = { paper: "NEET_2026_Physics_50", index: 20 };
  const docs = {
    t1: { status: "verified", basedOn: a },
    t2: { status: "unchecked", basedOn: b },
    t3: { status: "verified", basedOn: a },
    t4: { status: "verified", basedOn: { ...b, index: "20" } },
    q1: { status: "verified" },
  };
  const got = pickTwins(docs, [a, b], ["t1"], () => 0);
  assert.deepEqual(got.map((d) => d.id), ["t3", "t4"]);
  assert.deepEqual(pickTwins(docs, [a], ["t1", "t3"]), []);
});

test("twinRoom: rejected twins don't count toward the cap", () => {
  const a = { paper: "P", index: 1 };
  const docs = Object.fromEntries(Array.from({ length: TWIN_CAP }, (_, i) => [`t${i}`, { status: i === 0 ? "rejected" : "unchecked", basedOn: a }]));
  assert.equal(twinRoom(docs, a), 1);
  assert.equal(twinRoom(docs, { paper: "P", index: 2 }), TWIN_CAP);
});
