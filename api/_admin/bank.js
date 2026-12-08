import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../../lib/firebaseadmin.js";
import { BANK_COLLECTIONS, STATUSES, STATUS, EXAMS, EXAM_SUBJECTS, indexDocId, findChapter, cleanQuestion, cleanTopicChapter } from "../../lib/bank.js";
import { writeIndex } from "../../lib/bankStore.js";
import { HttpError, requireId, countWhere, str } from "./shared.js";
import { logAdmin } from "./log.js";

// Content bank page (AI_COST_PLAN_SPEC.md §6.4): spot-check and edit the pre-generated
// questions, PYQ solutions and important topics. "needsReview" items — where the two models
// disagreed — are hidden from students until someone here sets them to verified (or fixes and
// verifies them). Setting a question's status also adds it to / removes it from bankIndex.

const PAGE = 25;
const MAX_ADD = 50; // questions per "Add questions" save

function requireCollection(c) {
  if (!BANK_COLLECTIONS.includes(c)) throw new HttpError(400, "Unknown collection.");
  return c;
}

function requireStatus(s) {
  if (!STATUSES.includes(s)) throw new HttpError(400, "Unknown status.");
  return s;
}

// The fields an admin may change, per collection, cleaned like the script cleans model output.
function editedFields(collection, item) {
  if (collection === "questionBank") {
    const q = cleanQuestion(item);
    if (!q) throw new HttpError(400, "A question needs text, four different options and a correct answer.");
    return { ...q, difficulty: q.difficulty || "Medium" };
  }
  if (collection === "pyqSolutions") {
    const solution = str(item?.solution, 4000);
    if (!solution) throw new HttpError(400, "The solution can't be empty.");
    return { solution };
  }
  const c = cleanTopicChapter(item);
  if (!c) throw new HttpError(400, "Add at least one topic.");
  return c;
}

export const BANK_ACTIONS = {
  // { exam, subject } → { chapters: { "1st": { name: verifiedCount }, "2nd": {…} } } for the
  // Add questions form, so the team can see which chapters still need questions.
  async "bank-chapter-counts"({ exam, subject }) {
    if (!EXAMS.includes(exam)) throw new HttpError(400, "Unknown exam.");
    const subj = str(subject, 40);
    const snap = await adminDb.collection("bankIndex").doc(indexDocId(exam, subj)).get();
    const chapters = { "1st": {}, "2nd": {} };
    for (const c of Object.values(snap.exists ? snap.data().chapters || {} : {})) {
      if (c?.puc && c.chapter && chapters[c.puc]) chapters[c.puc][c.chapter] = (c.ids || []).length;
    }
    return { chapters };
  },

  // { exams[], subject, puc, chapter, questions[] } — written by the team, so they go straight
  // in as "verified" (students get them in mock and chapter tests at once), one copy per exam.
  async "bank-add"({ exams, subject, puc, chapter, questions }, admin) {
    const subj = str(subject, 40);
    const examList = [...new Set(Array.isArray(exams) ? exams : [])];
    if (!examList.length) throw new HttpError(400, "Pick at least one exam.");
    for (const ex of examList) {
      if (!EXAMS.includes(ex)) throw new HttpError(400, "Unknown exam.");
      if (!EXAM_SUBJECTS[ex].includes(subj)) throw new HttpError(400, `${subj || "That subject"} isn't part of ${ex}.`);
    }
    const ch = findChapter(subj, str(chapter, 200), puc === "1st" || puc === "2nd" ? puc : undefined);
    if (!ch) throw new HttpError(400, "Pick a chapter from the syllabus.");
    const list = Array.isArray(questions) ? questions : [];
    if (!list.length) throw new HttpError(400, "Add at least one question.");
    if (list.length > MAX_ADD) throw new HttpError(400, `At most ${MAX_ADD} questions at a time.`);
    const cleaned = list.map((q, i) => {
      const c = cleanQuestion(q);
      if (!c) throw new HttpError(400, `Question ${i + 1} needs text, four different options and a correct answer.`);
      return { ...c, difficulty: c.difficulty || "Medium" };
    });

    const now = Date.now();
    const by = admin.email || admin.uid;
    const items = examList.flatMap((exam) => cleaned.map((q) => ({
      id: `a-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
      data: { ...q, exam, subject: subj, puc: ch.puc, chapter: ch.chapter, chKey: ch.chKey, status: STATUS.VERIFIED, source: "admin", createdBy: by, createdAt: now, reviewedBy: by, reviewedAt: now },
    })));
    // Firestore batches hold 500 writes; each question is 2 (the doc and its index entry).
    for (let i = 0; i < items.length; i += 200) {
      const batch = adminDb.batch();
      for (const it of items.slice(i, i + 200)) {
        batch.set(adminDb.collection("questionBank").doc(it.id), it.data);
        writeIndex(batch, adminDb, FieldValue, it.id, it.data);
      }
      await batch.commit();
    }
    await logAdmin(admin, "bank-add", `${subj} · ${ch.puc} PUC · ${ch.chapter}`, { exams: examList, questions: cleaned.length });
    return { added: items.length };
  },

  async "bank-summary"() {
    const counts = {};
    await Promise.all(BANK_COLLECTIONS.flatMap((c) => STATUSES.map(async (s) => {
      const n = await countWhere(adminDb.collection(c).where("status", "==", s)).catch(() => null);
      (counts[c] = counts[c] || {})[s] = n;
    })));
    return { counts };
  },

  async "bank-list"({ collection, status, exam, subject, after }) {
    const c = requireCollection(collection);
    let q = adminDb.collection(c).where("status", "==", requireStatus(status));
    if (exam && c !== "pyqSolutions") {
      if (!EXAMS.includes(exam)) throw new HttpError(400, "Unknown exam.");
      q = q.where("exam", "==", exam);
    }
    if (subject && c !== "pyqSolutions") q = q.where("subject", "==", str(subject, 40));
    q = q.orderBy(FieldPath.documentId()).limit(PAGE + 1);
    if (after) q = q.startAfter(requireId(after, "after"));
    const snap = await q.get();
    const items = snap.docs.slice(0, PAGE).map((d) => ({ id: d.id, ...d.data() }));
    return { items, next: snap.docs.length > PAGE ? items.at(-1).id : null };
  },

  // { collection, id, item?, status } — item edits the content; status moves it.
  async "bank-save"({ collection, id, item, status }, admin) {
    const c = requireCollection(collection);
    const docId = requireId(id);
    const newStatus = requireStatus(status);
    const ref = adminDb.collection(c).doc(docId);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, "That item is gone.");
      const fields = item ? editedFields(c, item) : {};
      const next = { ...snap.data(), ...fields, status: newStatus };
      tx.set(ref, { ...fields, status: newStatus, reviewedBy: admin.email || admin.uid, reviewedAt: Date.now() }, { merge: true });
      if (c === "questionBank") writeIndex(tx, adminDb, FieldValue, docId, next);
    });
    await logAdmin(admin, "bank-save", `${c}/${docId}`, { status: newStatus, edited: Boolean(item) });
    return { ok: true };
  },
};
