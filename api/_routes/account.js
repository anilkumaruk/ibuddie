import Razorpay from "razorpay";
import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { r2DeletePrefix } from "../../lib/r2.js";
import { releaseSeat } from "../../lib/licenseStore.js";
import { monthKey } from "../../lib/usage.js";
import { prevMonth } from "../../lib/battle.js";

// POST /api/account { action: "delete", confirm: "DELETE" } — a student deletes their own
// iBuddie account (Settings → Privacy & Security). Google Play requires this in the app and
// on the web (/delete-account). It:
//   1. stops any Razorpay auto-renewal right away, so nothing is charged again,
//   2. deletes everything stored for them: users/{uid} with its subcollections (chats,
//      mock-test results, study plan, revision reviews), AI usage meters, practice history,
//      their college membership (students only) and college-plan seat (given back to the
//      college), their problem reports and the study
//      diagrams they made (R2, studyImages/<uid>/),
//   3. deletes the sign-in itself (Firebase Auth).
// Staff of a college (admin/teacher) are refused: removing them would leave the college
// without its owner, so that goes through support.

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
    return { uid: d.uid };
  } catch {
    throw new HttpError(401, "Your session expired. Please sign in again.");
  }
}

async function cancelSubscriptions(subscriptions) {
  const ids = [...new Set(Object.values(subscriptions || {}).map((s) => s?.subscriptionId).filter(Boolean))];
  if (!ids.length) return;
  const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  for (const id of ids) {
    try {
      // Immediately (not at cycle end): the account is going away, so no renewal may follow.
      await razorpay.subscriptions.cancel(id, { cancel_at_cycle_end: 0 });
    } catch (e) {
      // Already cancelled/completed subscriptions can't be cancelled again; anything else
      // must stop the deletion, or the student could keep being charged with no account.
      const desc = String(e?.error?.description || e?.message || "");
      if (!/cancel|complet|expire|not active|status/i.test(desc)) {
        console.error("Account delete: Razorpay cancel failed", id, e);
        throw new HttpError(502, "We couldn't stop your subscription's auto-renewal, so nothing was deleted. Please try again in a minute.");
      }
    }
  }
}

async function deleteAccount(uid) {
  const userRef = adminDb.collection("users").doc(uid);
  const [userSnap, memberSnap] = await Promise.all([userRef.get(), adminDb.collection("memberships").doc(uid).get()]);
  const role = memberSnap.exists ? memberSnap.data().role : null;
  if (role && role !== "student") {
    throw new HttpError(409, "You're a staff member of a college on iBuddie. Please use Help & Support → Report a problem and we'll remove your account.");
  }

  await cancelSubscriptions(userSnap.exists ? userSnap.data().subscriptions : null);

  try {
    await r2DeletePrefix(`studyImages/${uid}/`);
  } catch (e) {
    // No R2 here (local dev without keys) means there are no diagrams to delete.
    if (e.status !== 503) {
      console.error("Account delete: study diagrams not deleted", e);
      throw new HttpError(502, "We couldn't delete your diagrams just now, so nothing was deleted. Please try again in a minute.");
    }
  }

  // Give a college-plan seat back to the college (it paid for the seat, not the person).
  await releaseSeat(adminDb, uid, { updateProfile: false });

  const reports = await adminDb.collection("feedback").where("uid", "==", uid).get();
  const focus = await adminDb.collection("focusSessions").where("uid", "==", uid).get();
  await Promise.all([
    adminDb.recursiveDelete(userRef),
    ...["aiUsage", "activity", "limitHits", "guestUsage", "bankSeen", "feedbackLimits", "memberships", "licenseAttempts", "whatsappContacts", "emailPrefs", "battleUsage", "battleBoardHidden"].map((c) => adminDb.collection(c).doc(uid).delete()),
    ...reports.docs.map((d) => d.ref.delete()),
    ...focus.docs.map((d) => d.ref.delete()),
    // Off the battle leaderboards students can see (this month and last).
    ...[monthKey(Date.now()), prevMonth(monthKey(Date.now()))].map((m) => adminDb.collection("battleBoard").doc(m).collection("players").doc(uid).delete()),
  ]);

  try {
    await adminAuth.deleteUser(uid);
  } catch (e) {
    if (e?.code !== "auth/user-not-found") throw e;
  }
}

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") throw new HttpError(405, "Method not allowed");
    const { action, confirm } = req.body || {};
    if (action !== "delete") throw new HttpError(400, "Unknown action.");
    if (confirm !== "DELETE") throw new HttpError(400, 'Type DELETE to confirm.');
    const caller = await getCaller(req);
    await deleteAccount(caller.uid);
    return res.status(200).json({ ok: true });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error("Account delete failed:", e);
    return res.status(status).json({ error: status === 500 ? "Something went wrong. Please try again, or report it from Help & Support." : e.message });
  }
}
