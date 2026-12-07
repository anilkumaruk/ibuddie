import { adminDb } from "../../lib/firebaseadmin.js";
import { cleanTrick, trickProblems } from "../../lib/adminOps.js";
import { HttpError, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// Content page: Trick Bank edits. The built-in bank ships in the app bundle
// (src/data/tricksBank.js); the team's edits live in content/tricks.overrides
// ({ [id]: trick | { deleted: true } }) and are merged in by the app via the cached
// /api/public?what=tricks.

const TRICKS_DOC = () => adminDb.collection("content").doc("tricks");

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
};
