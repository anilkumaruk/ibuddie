// Firestore writes for the content bank, shared by /api/bank, the admin review page and
// scripts/build-content-bank.js. `db` and `FieldValue` are passed in (firebase-admin).

import { indexDocId, MISC_KEY, STATUS } from "./bank.js";

// Adds (verified) or removes (anything else) one question in bankIndex/{exam}_{subject}, as part
// of a write batch or transaction (`w` has .set()).
export function writeIndex(w, db, FieldValue, id, q) {
  if (!q?.exam || !q?.subject) return;
  const key = q.chKey || MISC_KEY;
  const add = q.status === STATUS.VERIFIED;
  w.set(
    db.collection("bankIndex").doc(indexDocId(q.exam, q.subject)),
    {
      exam: q.exam,
      subject: q.subject,
      chapters: { [key]: { puc: q.puc || null, chapter: q.chapter || null, ids: add ? FieldValue.arrayUnion(id) : FieldValue.arrayRemove(id) } },
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

// Writes many docs in chunks (a Firestore batch takes ≤ 500 writes; index writes count too).
// items: [{ collection, id, data }]. Question docs also update the index.
export async function writeChunked(db, FieldValue, items, { chunk = 200, onChunk } = {}) {
  for (let i = 0; i < items.length; i += chunk) {
    const batch = db.batch();
    for (const { collection, id, data, merge } of items.slice(i, i + chunk)) {
      batch.set(db.collection(collection).doc(id), data, merge ? { merge: true } : {});
      if (collection === "questionBank" && data.status) writeIndex(batch, db, FieldValue, id, data);
    }
    await batch.commit();
    onChunk?.(Math.min(i + chunk, items.length), items.length);
  }
}
