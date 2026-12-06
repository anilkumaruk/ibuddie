import { adminDb } from "../../lib/firebaseadmin.js";
import { FEEDBACK_STATUSES, cleanReply, cleanNotice, liveNotices } from "../../lib/adminOps.js";
import { HttpError, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// Feedback inbox ("report a problem" from students, "contact support" from college staff)
// and the notices students see as a banner.

const LIST_LIMIT = 200;

export const INBOX_ACTIONS = {
  async feedback({ status, source }) {
    const snap = await adminDb.collection("feedback").orderBy("createdAt", "desc").limit(LIST_LIMIT).get();
    const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const counts = Object.fromEntries(FEEDBACK_STATUSES.map((s) => [s, all.filter((f) => f.status === s).length]));
    const items = all.filter((f) => (!status || f.status === status) && (!source || f.source === source));
    return { items, counts, capped: all.length === LIST_LIMIT };
  },

  async "feedback-reply"({ id, text, resolve }, admin) {
    const fid = requireId(id);
    let reply;
    try {
      reply = cleanReply(text);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const ref = adminDb.collection("feedback").doc(fid);
    const owner = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) throw new HttpError(404, "That message was deleted.");
      const replies = [...(snap.data().replies || []), { from: "team", text: reply, at: Date.now(), by: admin.name || "iBuddie team" }].slice(-50);
      tx.update(ref, { replies, status: resolve ? "resolved" : "replied", updatedAt: Date.now(), unreadForUser: true });
      return snap.data();
    });
    // The app already reads users/{uid} on start, so a flag there lights the bell without the
    // app polling the inbox. Guests have no users doc; they see replies under My reports.
    if (owner.uid && !owner.guest) {
      await adminDb.collection("users").doc(owner.uid).set({ supportUnread: true }, { merge: true }).catch((e) => console.error("supportUnread flag failed:", e.message));
    }
    await logAdmin(admin, "feedback-reply", fid, { resolve: Boolean(resolve) });
    return { ok: true };
  },

  async "feedback-status"({ id, status }, admin) {
    const fid = requireId(id);
    if (!FEEDBACK_STATUSES.includes(status)) throw new HttpError(400, "Unknown status");
    await adminDb.collection("feedback").doc(fid).update({ status, updatedAt: Date.now() });
    await logAdmin(admin, "feedback-status", fid, { status });
    return { ok: true };
  },

  async notices() {
    const snap = await adminDb.collection("notices").orderBy("createdAt", "desc").limit(100).get();
    const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    const live = new Set(liveNotices(items).map((n) => n.id));
    return { items: items.map((n) => ({ ...n, live: live.has(n.id) })) };
  },

  async "notice-save"(body, admin) {
    let notice;
    try {
      notice = cleanNotice(body);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const col = adminDb.collection("notices");
    if (body.id) {
      const ref = col.doc(requireId(body.id));
      if (!(await ref.get()).exists) throw new HttpError(404, "That notice was deleted.");
      await ref.update({ ...notice, updatedAt: Date.now() });
      await logAdmin(admin, "notice-edit", ref.id, { title: notice.title });
      return { ok: true, id: ref.id };
    }
    const ref = await col.add({ ...notice, createdAt: Date.now(), createdBy: admin.email || admin.uid });
    await logAdmin(admin, "notice-create", ref.id, { title: notice.title });
    return { ok: true, id: ref.id };
  },

  async "notice-delete"({ id }, admin) {
    const nid = requireId(id);
    await adminDb.collection("notices").doc(nid).delete();
    await logAdmin(admin, "notice-delete", nid);
    return { ok: true };
  },
};
