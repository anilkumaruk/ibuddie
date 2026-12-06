import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../../lib/firebaseadmin.js";
import { cleanTrick, trickProblems, istDateKey } from "../../lib/adminOps.js";
import { lectureCacheKey } from "../../lib/lectureCache.js";
import { PUC_SYLLABUS } from "../../src/data/pucSyllabus.js";
import { HttpError, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// Content page: Trick Bank edits, and pre-making AI lectures for chapters that don't have one.
//
// Tricks: the built-in bank ships in the app bundle (src/data/tricksBank.js); the team's
// edits live in content/tricks.overrides ({ [id]: trick | { deleted: true } }) and are merged
// in by the app via the cached /api/public?what=tricks.
//
// Lectures, in two steps so each stays inside the 300 s function limit and the team can read
// the script before paying for audio:
//   lecture-script → Sonnet writes the script → lectureDrafts/{cacheKey}
//   lecture-audio  → voices the draft → lectures/{cacheKey} (what students get) → draft removed

const TRICKS_DOC = () => adminDb.collection("content").doc("tricks");
export const LECTURE_EXAMS = ["NEET", "JEE", "KCET", "Boards"];
// Must match scripts/pregenerate-lectures.js — NEET has no Maths, JEE no Biology.
export const SUBJECTS_BY_EXAM = {
  NEET: ["Physics", "Chemistry", "Biology"],
  JEE: ["Physics", "Chemistry", "Mathematics"],
  KCET: ["Physics", "Chemistry", "Mathematics", "Biology"],
  Boards: ["Physics", "Chemistry", "Mathematics", "Biology"],
};
// Sonnet tokens per lecture script, averaged from real runs (see pregenerate-lectures.js).
const LECTURE_TOKENS = { in: 700, out: 11000 };

function requireLecture({ subject, topic, exam }) {
  if (!LECTURE_EXAMS.includes(exam)) throw new HttpError(400, "Unknown exam");
  if (!SUBJECTS_BY_EXAM[exam].includes(subject)) throw new HttpError(400, `${exam} doesn't include ${subject}`);
  const years = PUC_SYLLABUS[subject] || {};
  const puc = Object.keys(years).find((y) => years[y].includes(topic));
  if (!puc) throw new HttpError(400, `${topic || "That chapter"} isn't in the ${subject} syllabus.`);
  return { subject, topic, exam, puc, key: lectureCacheKey({ subject, topic, exam }) };
}

let coverageCache = { at: 0, data: null };

async function lectureCoverage(fresh) {
  if (!fresh && coverageCache.data && Date.now() - coverageCache.at < 5 * 60_000) return coverageCache.data;
  // select() keeps these reads small: lecture docs carry every segment's script.
  const [lectures, drafts] = await Promise.all([
    adminDb.collection("lectures").select("subject", "topic", "exam").get(),
    adminDb.collection("lectureDrafts").select("createdAt", "segmentCount").get(),
  ]);
  const ready = new Set(lectures.docs.map((d) => d.id));
  const draftInfo = Object.fromEntries(drafts.docs.map((d) => [d.id, d.data()]));
  const exams = LECTURE_EXAMS.map((exam) => ({
    exam,
    subjects: SUBJECTS_BY_EXAM[exam].map((subject) => ({
      subject,
      years: Object.entries(PUC_SYLLABUS[subject]).map(([puc, topics]) => ({
        puc,
        chapters: topics.map((topic) => {
          const key = lectureCacheKey({ subject, topic, exam });
          return { topic, status: ready.has(key) ? "ready" : draftInfo[key] ? "draft" : "missing", draftAt: draftInfo[key]?.createdAt || null };
        }),
      })),
    })),
  }));
  coverageCache = { at: Date.now(), data: { exams } };
  return coverageCache.data;
}

async function recordLectureUsage() {
  const inc = (n) => FieldValue.increment(n);
  await adminDb.collection("usageDaily").doc(istDateKey()).set({
    date: istDateKey(),
    models: { lecture: { q: inc(1), in: inc(LECTURE_TOKENS.in), out: inc(LECTURE_TOKENS.out) } },
    updatedAt: Date.now(),
  }, { merge: true }).catch((e) => console.error("lecture usage log failed:", e.message));
}

export const CONTENT_ACTIONS = {
  async tricks() {
    const snap = await TRICKS_DOC().get();
    return { overrides: snap.exists ? snap.data().overrides || {} : {}, updatedAt: snap.exists ? snap.data().updatedAt || null : null };
  },

  async "trick-save"({ trick, isNew }, admin) {
    const t = cleanTrick(trick || {});
    const problems = trickProblems(t);
    if (problems.length) throw new HttpError(400, `Fix these first: ${problems.join("; ")}.`);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(TRICKS_DOC());
      const overrides = snap.exists ? snap.data().overrides || {} : {};
      if (isNew && overrides[t.id] && !overrides[t.id].deleted) throw new HttpError(409, `There's already a trick with id ${t.id}.`);
      overrides[t.id] = t;
      tx.set(TRICKS_DOC(), { overrides, updatedAt: Date.now(), updatedBy: admin.email || admin.uid });
    });
    await logAdmin(admin, "trick-save", t.id, { title: t.title });
    return { ok: true };
  },

  // Hides a trick (built-in or added). Undo with trick-reset.
  async "trick-delete"({ id }, admin) {
    const tid = requireId(id);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(TRICKS_DOC());
      const overrides = snap.exists ? snap.data().overrides || {} : {};
      overrides[tid] = { deleted: true };
      tx.set(TRICKS_DOC(), { overrides, updatedAt: Date.now(), updatedBy: admin.email || admin.uid });
    });
    await logAdmin(admin, "trick-delete", tid);
    return { ok: true };
  },

  // Drops the team's edit: a built-in goes back to the shipped version; an added one is removed.
  async "trick-reset"({ id }, admin) {
    const tid = requireId(id);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(TRICKS_DOC());
      const overrides = snap.exists ? snap.data().overrides || {} : {};
      delete overrides[tid];
      tx.set(TRICKS_DOC(), { overrides, updatedAt: Date.now(), updatedBy: admin.email || admin.uid });
    });
    await logAdmin(admin, "trick-reset", tid);
    return { ok: true };
  },

  async "lecture-status"({ fresh }) {
    return lectureCoverage(Boolean(fresh));
  },

  async "lecture-script"(body, admin) {
    const job = requireLecture(body);
    const ref = adminDb.collection("lectureDrafts").doc(job.key);
    const [ready, draft] = await Promise.all([adminDb.collection("lectures").doc(job.key).get(), ref.get()]);
    if (ready.exists) throw new HttpError(409, "That lecture is already live.");
    if (draft.exists) return { ok: true, existing: true };
    let script;
    try {
      const { generateLectureScript } = await import("../_routes/generate-lecture.js");
      script = await generateLectureScript(job.subject, job.topic, job.exam);
    } catch (e) {
      console.error("lecture-script failed:", e.message, e.details?.slice?.(0, 300));
      throw new HttpError(502, `The lecture writer failed: ${e.message}. Try again.`);
    }
    if (!Array.isArray(script?.segments) || !script.segments.length) throw new HttpError(502, "The lecture writer returned no segments. Try again.");
    await recordLectureUsage();
    await ref.set({ subject: job.subject, topic: job.topic, exam: job.exam, script, segmentCount: script.segments.length, createdAt: Date.now(), createdBy: admin.email || admin.uid });
    coverageCache = { at: 0, data: null };
    await logAdmin(admin, "lecture-script", job.key);
    return { ok: true, segments: script.segments.length };
  },

  async "lecture-draft"(body) {
    const job = requireLecture(body);
    const snap = await adminDb.collection("lectureDrafts").doc(job.key).get();
    if (!snap.exists) throw new HttpError(404, "No draft for that chapter.");
    const d = snap.data();
    return {
      topic: d.topic, createdAt: d.createdAt,
      segments: (d.script.segments || []).map((s) => ({ id: s.id, title: s.slide_title, bullets: s.slide_bullets || [], narration: s.narration, checkpoint: s.checkpoint || null })),
    };
  },

  async "lecture-audio"(body, admin) {
    const job = requireLecture(body);
    const ref = adminDb.collection("lectureDrafts").doc(job.key);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, "Write the script first.");
    const { script } = snap.data();
    try {
      const { synthesizeLecture } = await import("../_routes/generate-lecture-audio.js");
      await synthesizeLecture({ topic: job.topic, segments: script.segments, subject: job.subject, exam: job.exam });
    } catch (e) {
      console.error("lecture-audio failed:", e.message);
      throw new HttpError(502, `Making the audio failed: ${e.message}. Try again — finished segments are re-made.`);
    }
    await ref.delete();
    coverageCache = { at: 0, data: null };
    await logAdmin(admin, "lecture-publish", job.key);
    return { ok: true };
  },

  async "lecture-discard"(body, admin) {
    const job = requireLecture(body);
    await adminDb.collection("lectureDrafts").doc(job.key).delete();
    coverageCache = { at: 0, data: null };
    await logAdmin(admin, "lecture-discard", job.key);
    return { ok: true };
  },
};
