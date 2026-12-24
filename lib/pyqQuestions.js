// Real past-paper questions transcribed from the original PDFs (scripts/pyq/), kept in the
// content-bank R2 bucket — not in the app bundle:
//   pyq-q/catalog.json                    { exams: { NEET: { "2025": { sets: { "45": { label, subjects: { Physics: 34 } } } } } } }
//   pyq-q/papers/{exam}_{year}_{subject}_{set}.json   [question | null] — index n-1 is printed question n,
//                                         null where a question was left out (needs a figure, dropped, …)
//   pyq-q/chapters/{exam}_{subject}.json  { [chapter]: [{ paper, index, question, options, correctIndex }] }
// A question is one of (JEE Advanced has all three):
//   single   { question, options[4], correctIndex }
//   multi    { type: "multi", question, options[4], correctIndices: [0, 2] }  one or more correct
//   numeric  { type: "numeric", question, options: [], answer: "2.36", accepted?: "2.35 to 2.37" }
// Answers come only from the official keys. Paper keys use the same shape as STORED_PYQ_PAPERS,
// so twins, solutions and labels work the same for both.

export const Q_PREFIX = "pyq-q/";
export const Q_CATALOG = `${Q_PREFIX}catalog.json`;
const KEY_RE = /^[A-Z]+_\d{4}_[A-Za-z]+_[A-Za-z0-9]+$/;
export const isPaperKey = (key) => KEY_RE.test(String(key || ""));
export const paperPath = (key) => `${Q_PREFIX}papers/${key}.json`;
export const chapterPath = (exam, subject) => `${Q_PREFIX}chapters/${exam}_${subject}.json`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// How a set code reads to a student: "45" → "Set 45", JEE "M0402S1" → "Main · 2 Apr · Shift 1",
// "AP1" → "Advanced · Paper 1" (as in lib/pyqPdfs.js).
export function setLabel(set) {
  const m = /^M(\d\d)(\d\d)S(\d)$/.exec(String(set || ""));
  if (m) return `Main · ${Number(m[2])} ${MONTHS[Number(m[1]) - 1]} · Shift ${m[3]}`;
  const adv = /^AP(\d)$/.exec(String(set || ""));
  if (adv) return `Advanced · Paper ${adv[1]}`;
  return `Set ${set}`;
}

// The fields a stored question keeps, by kind.
function cleanQuestion(q) {
  if (q.type === "multi") return { type: "multi", question: q.question, options: q.options, correctIndices: q.correctIndices };
  if (q.type === "numeric") {
    const out = { type: "numeric", question: q.question, options: [], answer: String(q.answer) };
    if (q.accepted) out.accepted = String(q.accepted);
    return out;
  }
  return { question: q.question, options: q.options, correctIndex: q.correctIndex };
}

// The answer written out, for an AI prompt or a short label: "B", "A, C", "2.36 (2.35 to 2.37)".
export function answerText(q) {
  if (!q) return "";
  if (q.type === "numeric") return `${q.answer}${q.accepted ? ` (accepted ${q.accepted})` : ""}`;
  if (q.type === "multi") return (q.correctIndices || []).map((i) => "ABCD"[i]).join(", ");
  return Number.isInteger(q.correctIndex) ? "ABCD"[q.correctIndex] : "";
}

// Built papers (scripts/pyq/build.py / adv_build.py paper.json) → every file to store.
export function buildQuestionFiles(papers) {
  const files = {};
  const catalog = { exams: {} };
  const chapters = {};
  for (const p of papers) {
    const year = String(p.year), set = String(p.code);
    const entry = { label: p.label || setLabel(set), subjects: {} };
    for (const [subject, list] of Object.entries(p.subjects || {})) {
      if (!list.length) continue;
      const key = `${p.exam}_${year}_${subject}_${set}`;
      if (!isPaperKey(key)) throw new Error(`Bad paper key ${key}`);
      const arr = new Array(Math.max(...list.map((q) => q.n))).fill(null);
      for (const q of list) {
        const clean = cleanQuestion(q);
        if (q.chapter) clean.topic = q.chapter;
        arr[q.n - 1] = clean;
        if (q.chapter) {
          const ck = `${p.exam}_${subject}`;
          ((chapters[ck] ||= {})[q.chapter] ||= []).push({ paper: key, index: q.n - 1, ...clean });
        }
      }
      files[paperPath(key)] = arr;
      entry.subjects[subject] = list.length;
    }
    if (!Object.keys(entry.subjects).length) continue;
    // KCET comes as one file per subject that share a set code: merge them.
    const sets = ((catalog.exams[p.exam] ||= {})[year] ||= { sets: {} }).sets;
    sets[set] = { label: entry.label, subjects: { ...sets[set]?.subjects, ...entry.subjects } };
  }
  for (const [ck, byChapter] of Object.entries(chapters)) {
    const [exam, subject] = ck.split("_");
    files[chapterPath(exam, subject)] = byChapter;
  }
  files[Q_CATALOG] = catalog;
  return files;
}

// Sets of one exam year that have questions for this subject: { "45": "Set 45" }.
export function setsFor(catalog, exam, year, subject) {
  const sets = catalog?.exams?.[exam]?.[year]?.sets || {};
  return Object.fromEntries(Object.entries(sets).filter(([, s]) => s.subjects?.[subject]).map(([code, s]) => [code, s.label]));
}
