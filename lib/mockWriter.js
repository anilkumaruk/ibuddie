// Live mock-test writing (/api/mock-test): the exam-level prompt and how a test is split into
// small batches written in parallel. Each batch gets its own slice of the syllabus (different
// chapters for a full-syllabus test, different sub-topics for a chapter test), so the batches
// don't repeat each other and the whole test spreads like a real paper. Pure and edge-safe.

import { PUC_SYLLABUS } from "../src/data/pucSyllabus.js";
import { allTopics } from "./lessonVideos.js";
import { examQuestionRules } from "./examPatterns.js";
import { pucLabel } from "./bank.js";

export const BATCH_SIZE = 5;
export const MAX_LIVE_QUESTIONS = 15;

export function mockSystem(exam, subject) {
  return `You write multiple-choice questions for iBuddie, an exam-prep app for Karnataka PUC students.
Write questions at the real level of the exam below. They are practice questions you write yourself, never copies of real past papers.

${examQuestionRules(exam, subject)}

Rules:
- Exactly four options, exactly one correct. Wrong options are the mistakes students really make. Never "all of the above" or "none of the above".
- Numericals: clean values, units stated. Maths in plain text with Unicode (x², √, π, ×, →, ½, Δ, ⁻¹). No LaTeX, no markdown.
- Solve every question fully before writing it, then check that the option at correctIndex is right.
- Spread the correct answer across A, B, C and D (except fixed-order formats like Assertion–Reason, where the order is fixed but the right one varies).
- "explanation": the clean worked solution in 2–4 sentences, saying why the answer is right (and for statement formats, which statements are true). No hedging, no "wait" or "let me recheck".
- "topic": the sub-topic in 2–5 words. "difficulty": "Easy", "Medium" or "Hard".

Output ONLY a JSON array, no code fences, no other text:
[{"question": "...", "options": ["...", "...", "...", "..."], "correctIndex": 0, "explanation": "...", "topic": "...", "difficulty": "Medium"}]`;
}

// Sub-topics of one syllabus chapter, from the topic map (matched on its name or app name).
export function chapterTopics(subject, puc, chapter) {
  return allTopics()
    .filter((t) => t.subject === subject && t.year === puc && (t.chapter === chapter || t.appChapter === chapter))
    .map((t) => t.title);
}

function shuffled(list, random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// → [{ count, scope }] where scope is the user-message line saying what this batch covers.
export function planBatches({ subject, chapter, puc, topic, count, random = Math.random }) {
  const n = Math.min(Math.max(count, 3), MAX_LIVE_QUESTIONS);
  const sizes = [];
  for (let left = n; left > 0; left -= BATCH_SIZE) sizes.push(Math.min(BATCH_SIZE, left));

  if (topic) {
    return sizes.map((size, b) => ({
      count: size,
      scope: `${subject}: every question on "${topic}"${sizes.length > 1 ? `. This is part ${b + 1} of ${sizes.length}: take different angles from the other parts` : ""}.`,
    }));
  }

  if (chapter) {
    const topics = shuffled(chapterTopics(subject, puc, chapter), random);
    const where = `${subject}, ${pucLabel(puc)}, chapter "${chapter}"`;
    return sizes.map((size, b) => {
      const mine = topics.filter((_, i) => i % sizes.length === b);
      return {
        count: size,
        scope: mine.length
          ? `Every question from ${where}, covering these sub-topics: ${mine.join("; ")}.`
          : `Every question from ${where}. This is part ${b + 1} of ${sizes.length} of the test: take different sub-topics from the other parts.`,
      };
    });
  }

  // Full syllabus: one question per chapter where possible, chapters drawn across both years.
  const chapters = shuffled(syllabusChapters(subject), random);
  let next = 0;
  return sizes.map((size) => {
    const mine = [];
    for (let i = 0; i < size; i++) mine.push(chapters[next++ % Math.max(1, chapters.length)]);
    const list = [...new Set(mine.filter(Boolean).map((c) => `${c.chapter} (${c.puc} PUC)`))];
    return {
      count: size,
      scope: list.length
        ? `${subject}, one question from each of these chapters: ${list.join("; ")}.`
        : `${subject}, from across the 1st and 2nd PUC syllabus.`,
    };
  });
}

function syllabusChapters(subject) {
  const years = PUC_SYLLABUS[subject] || {};
  return ["1st", "2nd"].flatMap((puc) => (years[puc] || []).map((chapter) => ({ puc, chapter })));
}

// A written question whose solution argues with itself ("actually…", "only if read literally")
// usually has the wrong option marked. Live questions aren't double-checked, so drop those.
const UNSURE = /\b(actually|wait|re-?check|recalculat|re-?evaluat|let me|intended|read literally|on second thought|ambiguous|arguably)\b/i;
export function looksUnsure(q) {
  return UNSURE.test(q?.explanation || "");
}

// One spare per batch, so a question dropped as unusable doesn't leave the test short.
export const batchPrompt = (batch) => `${batch.scope}\nWrite ${batch.count + 1} questions.`;
