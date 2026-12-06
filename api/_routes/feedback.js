import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { cleanFeedback, cleanReply, feedbackAllowance, FEEDBACK_PER_DAY } from "../../lib/adminOps.js";

// "Report a problem" (students) and "Contact support" (college staff). Messages land in the
// admin panel's Feedback inbox; replies from the team show up under "My reports".
//
//   feedback/{id}        { uid, name, email, phone, source: "student"|"staff", collegeId, collegeName, role,
//                          category, message, page, userAgent, status: "open"|"replied"|"resolved",
//                          replies: [{ from: "team"|"user", text, at, by }], unreadForUser, createdAt, updatedAt }
//   feedbackLimits/{uid} { day, count } — at most FEEDBACK_PER_DAY new reports a day
//
// Server-written only: Firestore rules deny the client these collections.

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function getCaller(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!token) throw new HttpError(401, "Please sign in again.");
  try {
    const d = await adminAuth.verifyIdToken(token);
    return { uid: d.uid, guest: d.firebase?.sign_in_provider === "anonymous", name: d.name || "", email: d.email || null, phone: d.phone_number || null };
  } catch {
    throw new HttpError(401, "Your session expired. Please sign in again.");
  }
}

const ACTIONS = {
  async submit(caller, body) {
    let fields;
    try {
      fields = cleanFeedback(body);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const memberSnap = await adminDb.collection("memberships").doc(caller.uid).get();
    const m = memberSnap.exists ? memberSnap.data() : null;
    const staff = body.source === "staff" && m && m.role !== "student";
    let collegeName = null;
    if (m) collegeName = (await adminDb.collection("colleges").doc(m.collegeId).get()).data()?.name || null;

    const limitRef = adminDb.collection("feedbackLimits").doc(caller.uid);
    const ref = adminDb.collection("feedback").doc();
    await adminDb.runTransaction(async (tx) => {
      const allowance = feedbackAllowance((await tx.get(limitRef)).data());
      if (!allowance.allowed) throw new HttpError(429, `You can send ${FEEDBACK_PER_DAY} reports a day. Reply on an earlier one under "My reports", or try again tomorrow.`);
      tx.set(limitRef, { day: allowance.day, count: allowance.count + 1 });
      tx.set(ref, {
        ...fields,
        uid: caller.uid, name: m?.name || caller.name, email: caller.email, phone: caller.phone, guest: caller.guest,
        source: staff ? "staff" : "student",
        collegeId: m?.collegeId || null, collegeName, role: m?.role || null,
        status: "open", replies: [], unreadForUser: false, createdAt: Date.now(), updatedAt: Date.now(),
      });
    });
    return { ok: true, id: ref.id };
  },

  // The caller's own reports, newest first (no composite index needed: sorted here).
  async mine(caller) {
    const snap = await adminDb.collection("feedback").where("uid", "==", caller.uid).limit(30).get();
    const items = snap.docs
      .map((d) => {
        const f = d.data();
        return { id: d.id, category: f.category, message: f.message, status: f.status, replies: f.replies || [], unread: Boolean(f.unreadForUser), createdAt: f.createdAt, updatedAt: f.updatedAt };
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return { items, unread: items.filter((i) => i.unread).length };
  },

  async reply(caller, body) {
    let text;
    try {
      text = cleanReply(body.text);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const ref = adminDb.collection("feedback").doc(String(body.id || "x"));
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data().uid !== caller.uid) throw new HttpError(404, "That report wasn't found.");
      const replies = [...(snap.data().replies || []), { from: "user", text, at: Date.now() }].slice(-50);
      tx.update(ref, { replies, status: "open", unreadForUser: false, updatedAt: Date.now() });
    });
    return { ok: true };
  },

  async seen(caller, body) {
    const ids = (Array.isArray(body.ids) ? body.ids : []).slice(0, 30).map(String);
    if (!ids.length) return { ok: true };
    const snaps = await adminDb.getAll(...ids.map((id) => adminDb.collection("feedback").doc(id)));
    const batch = adminDb.batch();
    let n = 0;
    for (const s of snaps) {
      if (s.exists && s.data().uid === caller.uid && s.data().unreadForUser) {
        batch.update(s.ref, { unreadForUser: false });
        n++;
      }
    }
    if (n) await batch.commit();
    return { ok: true };
  },
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body || {};
  if (!Object.hasOwn(ACTIONS, String(body.action))) return res.status(400).json({ error: "Unknown action" });
  try {
    const caller = await getCaller(req);
    return res.status(200).json(await ACTIONS[body.action](caller, body));
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error(`feedback ${body.action} failed:`, e);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
