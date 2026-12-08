import test from "node:test";
import assert from "node:assert/strict";
import { scoreTest, markingText, examQuestionRules, examPattern, EXAM_PATTERNS } from "./examPatterns.js";
import { planBatches, chapterTopics, mockSystem, BATCH_SIZE } from "./mockWriter.js";

const qs = [0, 1, 2, 3, 0].map((c) => ({ correctIndex: c }));

test("NEET and JEE mark +4/−1, KCET and Boards +1 with no negative", () => {
  const answers = { 0: 0, 1: 1, 2: 0, 3: 1 }; // 2 right, 2 wrong, 1 blank
  assert.deepEqual(scoreTest(qs, answers, "NEET"), { correct: 2, wrong: 2, unanswered: 1, marks: 6, maxMarks: 20 });
  assert.equal(scoreTest(qs, answers, "JEE").marks, 6);
  assert.deepEqual(scoreTest(qs, answers, "KCET"), { correct: 2, wrong: 2, unanswered: 1, marks: 2, maxMarks: 5 });
  assert.equal(scoreTest(qs, {}, "NEET").marks, 0);
  assert.equal(markingText("NEET"), "+4 / −1");
  assert.equal(markingText("Boards"), "+1, no negative marking");
  assert.equal(examPattern("nonsense"), EXAM_PATTERNS.NEET);
});

test("every exam's format shares add up to 100", () => {
  for (const [exam, p] of Object.entries(EXAM_PATTERNS)) {
    assert.equal(p.styles.reduce((n, s) => n + s.share, 0), 100, exam);
    assert.equal(Object.values(p.mix).reduce((a, b) => a + b, 0), 100, exam);
  }
});

test("examQuestionRules drops numericals for Biology and spells out NEET formats", () => {
  const bio = examQuestionRules("NEET", "Biology");
  assert.ok(!/Short numerical/.test(bio));
  assert.match(bio, /Assertion \(A\)/);
  assert.match(bio, /Match List-I with List-II/);
  assert.match(examQuestionRules("NEET", "Physics"), /Short numerical/);
  assert.match(mockSystem("JEE", "Mathematics"), /JEE Main/);
});

test("planBatches splits into batches of 5 that cover different chapters", () => {
  const b = planBatches({ subject: "Physics", count: 15, random: () => 0.3 });
  assert.deepEqual(b.map((x) => x.count), [5, 5, 5]);
  const chapters = b.flatMap((x) => x.scope.split(": ")[1].replace(/\.$/, "").split("; "));
  assert.equal(new Set(chapters).size, chapters.length);
  assert.deepEqual(planBatches({ subject: "Physics", count: 7 }).map((x) => x.count), [5, 2]);
  assert.equal(planBatches({ subject: "Physics", count: 99 }).reduce((n, x) => n + x.count, 0), 15);
  assert.ok(BATCH_SIZE === 5);
});

test("a chapter test's batches share out the chapter's sub-topics", () => {
  const topics = chapterTopics("Physics", "1st", "Kinematics");
  assert.ok(topics.length >= 4);
  const b = planBatches({ subject: "Physics", chapter: "Kinematics", puc: "1st", count: 10, random: () => 0.5 });
  assert.equal(b.length, 2);
  for (const x of b) assert.match(x.scope, /chapter "Kinematics", covering these sub-topics: /);
  const used = b.flatMap((x) => x.scope.split("sub-topics: ")[1].replace(/\.$/, "").split("; "));
  assert.equal(used.length, topics.length);
});

test("a free-text topic (revision recall check) becomes the batch focus", () => {
  const b = planBatches({ subject: "Biology", topic: "Photosynthesis light reaction", count: 3 });
  assert.equal(b.length, 1);
  assert.equal(b[0].count, 3);
  assert.match(b[0].scope, /every question on "Photosynthesis light reaction"/);
});

test("looksUnsure catches self-contradicting solutions", async () => {
  const { looksUnsure } = await import("./mockWriter.js");
  assert.equal(looksUnsure({ explanation: "Statement II is actually correct, making the answer 'Both correct' only if read literally." }), true);
  assert.equal(looksUnsure({ explanation: "H = u²sin²θ/(2g) = 5 m." }), false);
});

test("an explanation naming a common mistake is not 'unsure'", async () => {
  const { looksUnsure } = await import("./mockWriter.js");
  assert.equal(looksUnsure({ explanation: "Using sin 60° by mistake gives the wrong value." }), false);
});
