// Homework / class tests set by teachers in the staff portal (api/_routes/college.js).
// Pure helpers so they can be unit-tested with `npm test`.
//
//   colleges/{collegeId}/homework/{id}
//     { classId, title, subject, chapter, questions: [{ question, options, correctIndex, explanation }], count,
//       dueAt, createdBy, createdByName, createdAt, submittedCount, scoreSum, totalSum }
//   colleges/{collegeId}/homework/{id}/submissions/{uid}
//     { name, rollNo, answers: [index|null], score, total, submittedAt, late }
//
// Answers stay on the server: students get the questions without them and see the answers
// only after they submit (scored here, not in the browser).

export const HOMEWORK_COUNTS = [5, 10, 15, 20, 25];
export const MAX_HOMEWORK_QUESTIONS = 30;
export const MIN_HOMEWORK_QUESTIONS = 3;
export const MAX_DUE_DAYS = 60;
const DAY_MS = 86400000;
const IST_OFFSET = "+05:30";

// Class exams are NEET / JEE / KCET / PUC; the question bank calls PUC "Boards".
export const bankExamFor = (classExam) => (classExam === "PUC" ? "Boards" : classExam || "NEET");

// "YYYY-MM-DD" → the end of that day in India. Must be today or later, within MAX_DUE_DAYS.
export function dueFromDate(dateStr, now = Date.now()) {
  const s = String(dateStr || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error("Pick a due date.");
  const due = Date.parse(`${s}T23:59:59${IST_OFFSET}`);
  if (!Number.isFinite(due)) throw new Error("Pick a due date.");
  if (due < now) throw new Error("The due date has already passed.");
  if (due > now + MAX_DUE_DAYS * DAY_MS) throw new Error(`Pick a due date within ${MAX_DUE_DAYS} days.`);
  return due;
}

const str = (v, max) => String(v ?? "").replace(/\s+$/g, "").trim().slice(0, max);

// A stored homework question (from the bank or typed by the teacher), or null if unusable.
export function homeworkQuestion(q) {
  if (!q || typeof q !== "object") return null;
  const question = str(q.question, 1500);
  const options = Array.isArray(q.options) ? q.options.map((o) => str(o, 400)) : [];
  const correctIndex = Number(q.correctIndex);
  if (!question || options.length < 2 || options.length > 6 || options.some((o) => !o)) return null;
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= options.length) return null;
  return { question, options, correctIndex, explanation: str(q.explanation, 2000) };
}

// What a student sees before submitting: no answers, no explanations.
export function questionsForStudent(questions) {
  return (questions || []).map((q) => ({ question: q.question, options: q.options }));
}

// answers: one option index (or null for skipped) per question. Anything else counts as skipped.
export function scoreHomework(questions, answers) {
  const list = Array.isArray(answers) ? answers : [];
  const clean = (questions || []).map((q, i) => {
    const a = list[i];
    return Number.isInteger(a) && a >= 0 && a < q.options.length ? a : null;
  });
  const score = clean.reduce((n, a, i) => n + (a !== null && a === questions[i].correctIndex ? 1 : 0), 0);
  return { answers: clean, score, total: (questions || []).length };
}

export const pct = (score, total) => (total > 0 ? Math.round((score / total) * 100) : null);

// The list row staff see (no questions).
export function homeworkSummary(id, h, classSize = null) {
  return {
    id,
    classId: h.classId,
    title: h.title,
    subject: h.subject || "",
    chapter: h.chapter || "",
    count: h.count ?? (h.questions || []).length,
    dueAt: h.dueAt,
    createdBy: h.createdBy,
    createdByName: h.createdByName || "",
    createdAt: h.createdAt,
    submitted: h.submittedCount || 0,
    classSize,
    avgPct: pct(h.scoreSum || 0, h.totalSum || 0),
  };
}

// Per-question share of submitters who got it right — shows which questions the class missed.
export function questionStats(questions, submissions) {
  return (questions || []).map((q, i) => {
    let answered = 0;
    let correct = 0;
    for (const s of submissions) {
      const a = s.answers?.[i];
      if (a === null || a === undefined) continue;
      answered++;
      if (a === q.correctIndex) correct++;
    }
    return { answered, correct, correctPct: submissions.length ? Math.round((correct / submissions.length) * 100) : null };
  });
}

// Pending = not submitted and not past due (late submissions are still accepted).
export function homeworkState(h, submission, now = Date.now()) {
  if (submission) return submission.late ? "late" : "done";
  return now > h.dueAt ? "overdue" : "pending";
}
