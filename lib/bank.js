// Pre-generated content bank (AI_COST_PLAN_SPEC.md §6): the shapes, ids and pure helpers shared
// by scripts/build-content-bank.js (fills it), /api/bank (serves it), /api/public (topics, PYQ
// solutions) and the admin Content bank page (reviews it). Firestore is passed in or not used.
//
// Collections:
//   questionBank/{id}  { exam, subject, puc, chapter, chKey, difficulty, topic, question,
//                        options[4], correctIndex, explanation, status, source, check?, createdAt }
//                      id: q-NEET-PHY-1-04-m-07 (batch) · l-<random> (saved from a live mock)
//   pyqSolutions/{paperKey-index}  { paper, index, question, correctIndex (the paper's key),
//                        answerIndex (the model's), solution, status, check? }
//   importantTopics/{t-NEET-PHY-1-04}  { exam, subject, puc, chapter, chKey, weightage,
//                        weightRank, topics:[{ topic, why, focus, sampleQuestions[2] }], status }
//   bankIndex/{exam}_{subject}  { exam, subject, chapters: { "1_04": { puc, chapter, ids[] } } }
//                      — verified question ids only, so a mock costs 1 index read + the picks.
//   bankSeen/{uid}     { day: { key, served }, seen: { "NEET_Physics": [ids, newest last] } }
//                      — server-only, like aiUsage.
//
// Status: "unchecked" (written, not yet cross-checked) → "verified" (two models agree) or
// "needsReview" (they don't) → an admin can set any of these or "rejected". Students only
// ever get "verified".

import { PUC_SYLLABUS } from "../src/data/pucSyllabus.js";

export const STATUS = { UNCHECKED: "unchecked", VERIFIED: "verified", NEEDS_REVIEW: "needsReview", REJECTED: "rejected" };
export const STATUSES = Object.values(STATUS);
export const BANK_COLLECTIONS = ["questionBank", "pyqSolutions", "importantTopics"];

export const EXAM_SUBJECTS = {
  NEET: ["Physics", "Chemistry", "Biology"],
  JEE: ["Physics", "Chemistry", "Mathematics"],
  KCET: ["Physics", "Chemistry", "Mathematics", "Biology"],
  Boards: ["Physics", "Chemistry", "Mathematics", "Biology"],
};
export const EXAMS = Object.keys(EXAM_SUBJECTS);
export const SUBJECT_CODES = { Physics: "PHY", Chemistry: "CHE", Mathematics: "MAT", Biology: "BIO" };
export const PUCS = ["1st", "2nd"];
export const DIFFICULTIES = { e: "Easy", m: "Medium", h: "Hard" };
export const QUESTIONS_PER_REQUEST = 10; // × 3 difficulties = 30 per exam-chapter, ≈ 9,600 in all
export const MISC_KEY = "misc"; // live-mock questions with no chapter: full-syllabus mocks only
export const SEEN_CAP = 400; // per exam+subject; oldest drop off first

const pad2 = (n) => String(n).padStart(2, "0");

export const pucLabel = (puc) => (puc === "1st" ? "1st PUC (Class 11 equivalent, Karnataka)" : "2nd PUC (Class 12 equivalent, Karnataka)");
export const chapterKey = (puc, idx) => `${puc === "1st" ? 1 : 2}_${pad2(idx + 1)}`;
export const indexDocId = (exam, subject) => `${exam}_${subject}`;
export const seenKey = (exam, subject) => `${exam}_${subject}`;

// { puc, chapter, chKey } for a chapter name, or null when it isn't in the syllabus.
export function findChapter(subject, chapter, puc) {
  const years = PUC_SYLLABUS[subject] || {};
  for (const y of puc ? [puc] : PUCS) {
    const i = (years[y] || []).indexOf(chapter);
    if (i >= 0) return { puc: y, chapter, chKey: chapterKey(y, i) };
  }
  return null;
}

// Every exam × subject × PUC year × chapter the bank covers (319 today).
export function bankChapters({ exam, subject } = {}) {
  const out = [];
  for (const ex of EXAMS) {
    if (exam && ex !== exam) continue;
    for (const subj of EXAM_SUBJECTS[ex]) {
      if (subject && subj !== subject) continue;
      for (const puc of PUCS) {
        (PUC_SYLLABUS[subj]?.[puc] || []).forEach((chapter, i) => {
          const chKey = chapterKey(puc, i);
          out.push({ exam: ex, subject: subj, puc, chapter, chKey, base: `${ex}-${SUBJECT_CODES[subj]}-${chKey.replace("_", "-")}` });
        });
      }
    }
  }
  return out;
}

// ---- cleaning model output ---------------------------------------------------------------

const str = (v, max) => String(v ?? "").replace(/\s+$/g, "").trim().slice(0, max);

// One MCQ from the model or the admin editor → the stored shape, or null if it's unusable.
export function cleanQuestion(q) {
  if (!q || typeof q !== "object") return null;
  const question = str(q.question, 1500);
  const options = Array.isArray(q.options) ? q.options.map((o) => str(o, 400)) : [];
  const correctIndex = Number(q.correctIndex);
  if (!question || options.length !== 4 || options.some((o) => !o)) return null;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) return null;
  if (new Set(options.map((o) => o.toLowerCase())).size !== 4) return null;
  const diff = Object.values(DIFFICULTIES).find((d) => d.toLowerCase() === String(q.difficulty || "").toLowerCase());
  return {
    question,
    options,
    correctIndex,
    explanation: str(q.explanation ?? q.solution, 2000),
    topic: str(q.topic, 80),
    ...(diff ? { difficulty: diff } : {}),
  };
}

export function cleanTopicChapter(c) {
  if (!c || typeof c !== "object") return null;
  const topics = (Array.isArray(c.topics) ? c.topics : [])
    .map((t) => ({
      topic: str(t?.topic, 120),
      why: str(t?.why, 400),
      focus: str(t?.focus, 400),
      sampleQuestions: (Array.isArray(t?.sampleQuestions) ? t.sampleQuestions : []).map((s) => str(s, 500)).filter(Boolean).slice(0, 3),
    }))
    .filter((t) => t.topic)
    .slice(0, 5);
  if (!topics.length) return null;
  const weightage = str(c.weightage, 40) || "Medium";
  return { weightage, weightRank: weightRank(weightage), topics };
}

// "High" 3 · "Medium" 2 · "Low" 1, or a % (12% → 12.x so % sorts above words).
export function weightRank(w) {
  const pct = String(w || "").match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) return 10 + parseFloat(pct[1]);
  if (/high/i.test(w)) return 3;
  if (/med/i.test(w)) return 2;
  if (/low/i.test(w)) return 1;
  return 0;
}

// The model's JSON array, salvaging complete objects when the whole doesn't parse.
export function parseJsonArray(text) {
  const m = String(text || "").match(/\[[\s\S]*\]/);
  if (m) {
    try {
      const arr = JSON.parse(m[0]);
      if (Array.isArray(arr)) return arr;
    } catch {
      /* salvage below */
    }
  }
  const out = [];
  for (const chunk of String(text || "").match(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g) || []) {
    try {
      out.push(JSON.parse(chunk));
    } catch {
      /* skip */
    }
  }
  return out;
}

export function parseJsonObject(text) {
  const m = String(text || "").match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]);
  } catch {
    return null;
  }
}

// The checker's reply ends "ANSWER: C" → 2. null when it gave no clear letter.
export function parseAnswerLetter(text) {
  const all = [...String(text || "").matchAll(/ANSWER\s*[:：]\s*\(?([A-D])\)?/gi)];
  if (!all.length) return null;
  return "ABCD".indexOf(all[all.length - 1][1].toUpperCase());
}

export const LETTERS = ["A", "B", "C", "D"];

// What the checker sees: the question and options. Never anything about a student.
export function checkerPrompt(question, options) {
  return `${question}\n\n${options.map((o, i) => `${LETTERS[i]}) ${o}`).join("\n")}`;
}

// Status after the second model answered. Both must agree (and, for a PYQ, match the paper's key).
export function checkedStatus(expected, checkerAnswer, alsoExpected = expected) {
  return checkerAnswer != null && checkerAnswer === expected && expected === alsoExpected ? STATUS.VERIFIED : STATUS.NEEDS_REVIEW;
}

// ---- serving ----------------------------------------------------------------------------

function shuffle(arr, random) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Picks `count` question ids from a bankIndex doc. Unseen first, spread across chapters
// (round-robin over a shuffled chapter order) so a full-syllabus mock isn't one chapter.
// chKey limits it to one chapter; puc limits it to one year. → { ids, available }
export function pickIds(index, { chKey, puc, count, seen = [], random = Math.random }) {
  const seenSet = new Set(seen);
  const groups = Object.entries(index?.chapters || {})
    .filter(([k, c]) => (chKey ? k === chKey : puc ? c.puc === puc : true))
    .map(([, c]) => {
      const ids = [...new Set(c.ids || [])];
      return [...shuffle(ids.filter((id) => !seenSet.has(id)), random), ...shuffle(ids.filter((id) => seenSet.has(id)), random)];
    })
    .filter((g) => g.length);
  const available = groups.reduce((n, g) => n + g.length, 0);
  const unseenOf = (g) => g.filter((id) => !seenSet.has(id)).length;
  // Unseen ones across all chapters first, then repeats.
  const ids = [];
  for (const pass of [true, false]) {
    const queues = shuffle(groups, random).map((g) => (pass ? g.slice(0, unseenOf(g)) : g.slice(unseenOf(g))));
    let added = true;
    while (ids.length < count && added) {
      added = false;
      for (const q of queues) {
        if (ids.length >= count) break;
        const id = q.shift();
        if (id) {
          ids.push(id);
          added = true;
        }
      }
    }
  }
  return { ids, available };
}

export function addSeen(list, ids, cap = SEEN_CAP) {
  const add = new Set(ids);
  return [...(list || []).filter((id) => !add.has(id)), ...ids].slice(-cap);
}

// How many bank questions this student may still get today. null = no cap (paid plans).
export function bankAllowance(plan, servedToday) {
  const cap = plan?.bankPracticePerDay;
  if (cap == null) return null;
  return Math.max(0, cap - (Number(servedToday) || 0));
}

// What a student gets for one stored question: no status, source or checker notes.
export function publicQuestion(id, d) {
  return {
    id,
    question: d.question,
    options: d.options,
    correctIndex: d.correctIndex,
    explanation: d.explanation || "",
    solution: d.explanation || "",
    topic: d.topic || d.chapter || "",
    difficulty: d.difficulty || "Medium",
  };
}
