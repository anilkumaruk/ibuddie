import test from "node:test";
import assert from "node:assert/strict";
import { STORED_PYQ_PAPERS } from "../src/data/pyqPapers.js";
import { PUC_SYLLABUS } from "../src/data/pucSyllabus.js";
import { PYQ_CHAPTERS, parsePaperKey, paperLabel, realQuestionsFor } from "../src/data/pyqChapters.js";

test("every stored real paper has one syllabus chapter per question", () => {
  assert.deepEqual(Object.keys(PYQ_CHAPTERS).sort(), Object.keys(STORED_PYQ_PAPERS).sort());
  for (const [key, list] of Object.entries(PYQ_CHAPTERS)) {
    const { subject } = parsePaperKey(key);
    const chapters = new Set([...(PUC_SYLLABUS[subject]["1st"] || []), ...(PUC_SYLLABUS[subject]["2nd"] || [])]);
    assert.equal(list.length, STORED_PYQ_PAPERS[key].length, key);
    list.forEach((ch, i) => assert.ok(chapters.has(ch), `${key} #${i}: "${ch}" isn't a ${subject} chapter`));
  }
});

test("paper keys and labels", () => {
  assert.deepEqual(parsePaperKey("NEET_2026_Physics_50"), { exam: "NEET", year: "2026", subject: "Physics", set: "50" });
  assert.equal(parsePaperKey("junk"), null);
  assert.equal(paperLabel("NEET_2026_Physics_50", 11), "NEET 2026 · Set 50 · Q12");
  assert.equal(paperLabel("NEET_2026_Physics_50"), "NEET 2026 · Set 50");
});

test("real questions for a chapter, newest paper first, only that exam and subject", () => {
  const es = realQuestionsFor({ exam: "NEET", subject: "Physics", chapter: "Electrostatics" });
  assert.deepEqual(es.map((q) => q.index), [8, 20, 32, 33]);
  assert.ok(es.every((q) => q.paper === "NEET_2026_Physics_50" && q.question));
  assert.equal(realQuestionsFor({ exam: "KCET", subject: "Physics", chapter: "Electrostatics" }).length, 0);
  assert.equal(realQuestionsFor({ exam: "NEET", subject: "Chemistry", chapter: "Electrostatics" }).length, 0);
  const papers = { NEET_2025_Physics_50: [{ question: "old" }], NEET_2026_Physics_50: [{ question: "new" }] };
  const chapters = { NEET_2025_Physics_50: ["Waves"], NEET_2026_Physics_50: ["Waves"] };
  assert.deepEqual(realQuestionsFor({ exam: "NEET", subject: "Physics", chapter: "Waves" }, papers, chapters).map((q) => q.question), ["new", "old"]);
});
