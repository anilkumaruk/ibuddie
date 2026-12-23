import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQuestionFiles, setsFor, setLabel, isPaperKey, answerText, Q_CATALOG } from "./pyqQuestions.js";
import { paperLabel } from "../src/data/pyqChapters.js";

const q = (n, chapter) => ({ n, question: `Q${n}`, options: ["a", "b", "c", "d"], correctIndex: n % 4, chapter });

test("papers become one file per subject, a catalog and chapter lists", () => {
  const files = buildQuestionFiles([
    { exam: "NEET", year: 2025, code: "45", label: "Set 45", subjects: { Physics: [q(2, "Ray Optics"), q(4, "Units")], Chemistry: [q(47, "Units")], Biology: [] } },
    { exam: "JEE", year: 2026, code: "M0402S1", subjects: { Mathematics: [q(1)] } },
  ]);
  const phy = files["pyq-q/papers/NEET_2025_Physics_45.json"];
  assert.equal(phy.length, 4);
  assert.equal(phy[0], null);
  assert.deepEqual(phy[1], { question: "Q2", options: ["a", "b", "c", "d"], correctIndex: 2, topic: "Ray Optics" });
  assert.equal(files["pyq-q/papers/NEET_2025_Chemistry_45.json"][46].question, "Q47");
  assert.equal(files["pyq-q/papers/NEET_2025_Biology_45.json"], undefined);
  const cat = files[Q_CATALOG];
  assert.deepEqual(cat.exams.NEET["2025"].sets["45"], { label: "Set 45", subjects: { Physics: 2, Chemistry: 1 } });
  assert.equal(cat.exams.JEE["2026"].sets.M0402S1.label, "Main · 2 Apr · Shift 1");
  assert.deepEqual(files["pyq-q/chapters/NEET_Physics.json"]["Ray Optics"].map((x) => [x.paper, x.index]), [["NEET_2025_Physics_45", 1]]);
  assert.equal(files["pyq-q/chapters/NEET_Chemistry.json"].Units[0].index, 46);
  assert.equal(files["pyq-q/chapters/JEE_Mathematics.json"], undefined); // untagged: By year only
  assert.deepEqual(setsFor(cat, "NEET", "2025", "Physics"), { 45: "Set 45" });
  assert.deepEqual(setsFor(cat, "NEET", "2025", "Mathematics"), {});
  assert.deepEqual(setsFor(null, "NEET", "2025", "Physics"), {});
});

test("subjects of one set from separate files are merged", () => {
  const files = buildQuestionFiles([
    { exam: "KCET", year: 2025, code: "A1", label: "Version A1", subjects: { Physics: [q(1)] } },
    { exam: "KCET", year: 2025, code: "A1", label: "Version A1", subjects: { Chemistry: [q(1), q(2)] } },
  ]);
  assert.deepEqual(files[Q_CATALOG].exams.KCET["2025"].sets.A1, { label: "Version A1", subjects: { Physics: 1, Chemistry: 2 } });
});

test("JEE Advanced: multi-correct and numerical questions keep their answers", () => {
  const files = buildQuestionFiles([{ exam: "JEE", year: 2024, code: "AP1", label: "Advanced · Paper 1", subjects: { Physics: [
    { n: 1, question: "S", options: ["a", "b", "c", "d"], correctIndex: 3, chapter: "Units" },
    { n: 5, type: "multi", question: "M", options: ["a", "b", "c", "d"], correctIndices: [0, 2], chapter: "Units" },
    { n: 9, type: "numeric", question: "N", options: [], answer: "2.36", accepted: "2.35 to 2.37", correctIndex: 1 },
  ] } }]);
  const p = files["pyq-q/papers/JEE_2024_Physics_AP1.json"];
  assert.deepEqual(p[4], { type: "multi", question: "M", options: ["a", "b", "c", "d"], correctIndices: [0, 2], topic: "Units" });
  assert.deepEqual(p[8], { type: "numeric", question: "N", options: [], answer: "2.36", accepted: "2.35 to 2.37" });
  assert.equal(files[Q_CATALOG].exams.JEE["2024"].sets.AP1.label, "Advanced · Paper 1");
  assert.equal(files["pyq-q/chapters/JEE_Physics.json"].Units.length, 2);
  assert.deepEqual(p.map(answerText).filter(Boolean), ["D", "A, C", "2.36 (accepted 2.35 to 2.37)"]);
  assert.equal(setLabel("AP2"), "Advanced · Paper 2");
});

test("labels and keys", () => {
  assert.equal(setLabel("M0123S2"), "Main · 23 Jan · Shift 2");
  assert.equal(setLabel("A1"), "Set A1");
  assert.equal(paperLabel("JEE_2025_Physics_M0402S1", 30), "JEE 2025 · Main · 2 Apr · Shift 1 · Q31");
  assert.ok(isPaperKey("KCET_2024_Biology_A1"));
  assert.ok(!isPaperKey("../x"));
  assert.ok(!isPaperKey("NEET_2025_Physics_45/../../y"));
});
