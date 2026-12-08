import test from "node:test";
import assert from "node:assert/strict";
import { cleanLecture, lectureSections, lectureUserPrompt, MIN_LECTURE_WORDS } from "./lecture.js";

test("lectureSections splits on ## headings and drops the title", () => {
  const s = lectureSections("# Motion\n\nIntro line.\n\n## Why it matters\nFirst para.\n\nSecond para.\n## Recap\nDone.");
  assert.deepEqual(s, [
    { heading: "", paragraphs: ["Intro line."] },
    { heading: "Why it matters", paragraphs: ["First para.", "Second para."] },
    { heading: "Recap", paragraphs: ["Done."] },
  ]);
  assert.deepEqual(lectureSections(""), []);
});

test("cleanLecture rejects cut-off scripts", () => {
  assert.equal(cleanLecture("too short").ok, false);
  const long = `# T\n\n${"word ".repeat(MIN_LECTURE_WORDS + 5)}\n\n\n\nend`;
  const c = cleanLecture(long);
  assert.equal(c.ok, true);
  assert.ok(!c.script.includes("\n\n\n"));
});

test("lectureUserPrompt names subject, year, chapter and topic", () => {
  assert.equal(lectureUserPrompt({ subject: "Physics", year: "1st", chapter: "Motion", title: "Velocity" }), "Subject: Physics — 1st PUC\nChapter: Motion\nTopic: Velocity");
});
