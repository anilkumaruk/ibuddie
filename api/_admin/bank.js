import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../../lib/firebaseadmin.js";
import { BANK_COLLECTIONS, STATUSES, EXAMS, cleanQuestion, cleanTopicChapter } from "../../lib/bank.js";
import { writeIndex } from "../../lib/bankStore.js";
import { HttpError, requireId, countWhere, str } from "./shared.js";
import { logAdmin } from "./log.js";

// Content bank page (AI_COST_PLAN_SPEC.md §6.4): spot-check and edit the pre-generated
// questions, PYQ solutions and important topics. "needsReview" items — where the two models
// disagreed — are hidden from students until someone here sets them to verified (or fixes and
// verifies them). Setting a question's status also adds it to / removes it from bankIndex.

const PAGE = 25;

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
