// Firestore side of college plans (see lib/collegeLicense.js for the data layout). Every
// function takes `db` (firebase-admin Firestore) so tests can pass a fake.

import {
  normalizeLicenseCode, redeemBlock, seatFields, collegeSubscription, licenseState,
  failedAttemptsToday, MAX_FAILED_CODES_PER_DAY,
} from "./collegeLicense.js";
import { dayKey } from "./usage.js";

const BATCH_SEATS = 200; // 2 writes per seat, well under Firestore's 500 per batch

class StoreError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const licenses = (db) => db.collection("collegeLicenses");
const codes = (db) => db.collection("licenseCodes");
const seats = (db) => db.collection("licenseSeats");
const users = (db) => db.collection("users");
const attempts = (db) => db.collection("licenseAttempts");

const OFF = { active: false, expiresAt: 0 };
const mirror = (sub) => ({ subscriptions: { college: sub } });

async function countFailure(db, uid, now) {
  const ref = attempts(db).doc(uid);
  const snap = await ref.get();
  const failed = failedAttemptsToday(snap.exists ? snap.data() : null, dayKey(now)) + 1;
  await ref.set({ day: dayKey(now), failed, at: now });
}

// A student enters their college's code. Returns the new subscriptions.college entry.
export async function redeemCode(db, { uid, code, profile = {}, now = Date.now() }) {
  const clean = normalizeLicenseCode(code);
  if (clean.length < 6) throw new StoreError(400, "Enter the college code your college gave you.");
  const tries = await attempts(db).doc(uid).get();
  if (failedAttemptsToday(tries.exists ? tries.data() : null, dayKey(now)) >= MAX_FAILED_CODES_PER_DAY) {
    throw new StoreError(429, "Too many wrong codes today. Please check the code with your college and try again tomorrow.");
  }

  let refusal = null;
  const result = await db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(codes(db).doc(clean));
    const licenseId = codeSnap.exists ? codeSnap.data().licenseId : null;
    const [licSnap, seatSnap] = await Promise.all([
      licenseId ? tx.get(licenses(db).doc(licenseId)) : null,
      tx.get(seats(db).doc(uid)),
    ]);
    const lic = licSnap?.exists ? { id: licSnap.id, ...licSnap.data() } : null;
    const seat = seatSnap.exists ? seatSnap.data() : null;

    // Same college again: nothing to take, just refresh the copy on the profile.
    if (lic && seat?.licenseId === lic.id) {
      const sub = collegeSubscription({ ...seat, ...seatFields(lic) });
      tx.set(users(db).doc(uid), mirror(sub), { merge: true });
      return { sub, already: true };
    }

    const block = redeemBlock(lic, now);
    if (block) {
      refusal = { block, wrongCode: !lic };
      return null;
    }

    // Moving from another college's plan: give that seat back first (if it still counts).
    let oldLic = null;
    if (seat?.licenseId) {
      const oldSnap = await tx.get(licenses(db).doc(seat.licenseId));
      oldLic = oldSnap.exists ? { id: oldSnap.id, ...oldSnap.data() } : null;
      if (oldLic && licenseState(oldLic, now) === "active" && seat.active !== false) {
        throw new StoreError(409, `You're already on ${oldLic.name}'s plan until ${new Date(oldLic.expiresAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}. Leave it first in Settings.`);
      }
    }

    const fields = { ...seatFields(lic), name: String(profile.name || "").slice(0, 60), email: profile.email || null, phone: profile.phone || null, joinedAt: now };
    if (oldLic) tx.update(licenses(db).doc(oldLic.id), { used: Math.max(0, (Number(oldLic.used) || 0) - 1) });
    tx.update(licenses(db).doc(lic.id), { used: (Number(lic.used) || 0) + 1, updatedAt: now });
    tx.set(seats(db).doc(uid), fields);
    const sub = collegeSubscription(fields);
    tx.set(users(db).doc(uid), mirror(sub), { merge: true });
    return { sub, already: false };
  });

  if (refusal) {
    if (refusal.wrongCode) await countFailure(db, uid, now);
    throw new StoreError(400, refusal.block);
  }
  return result;
}

// Frees a student's seat (they left, the admin removed them, or the account was deleted).
// Returns the licence id that was freed, or null.
export async function releaseSeat(db, uid, { now = Date.now(), licenseId = null, updateProfile = true } = {}) {
  return db.runTransaction(async (tx) => {
    const seatSnap = await tx.get(seats(db).doc(uid));
    if (!seatSnap.exists) return null;
    const seat = seatSnap.data();
    if (licenseId && seat.licenseId !== licenseId) return null;
    const licSnap = await tx.get(licenses(db).doc(seat.licenseId));
    if (licSnap.exists) tx.update(licenses(db).doc(seat.licenseId), { used: Math.max(0, (Number(licSnap.data().used) || 0) - 1), updatedAt: now });
    tx.delete(seats(db).doc(uid));
    if (updateProfile) tx.set(users(db).doc(uid), mirror(OFF), { merge: true });
    return seat.licenseId;
  });
}

// For Settings: the student's college plan, if any.
export async function seatStatus(db, uid, now = Date.now()) {
  const snap = await seats(db).doc(uid).get();
  if (!snap.exists) return { seat: null };
  const seat = snap.data();
  const licSnap = await licenses(db).doc(seat.licenseId).get();
  const lic = licSnap.exists ? { id: licSnap.id, ...licSnap.data() } : null;
  return {
    seat: {
      collegeName: seat.collegeName, planId: seat.planId, expiresAt: seat.expiresAt, joinedAt: seat.joinedAt,
      state: lic ? licenseState(lic, now) : "expired",
    },
    subscription: collegeSubscription(seat),
  };
}

// After the admin changes a licence (plan, dates, pause/resume, name), copy the change onto
// every seat and every student's profile copy.
export async function syncSeats(db, lic) {
  const snap = await seats(db).where("licenseId", "==", lic.id).get();
  const fields = seatFields(lic);
  for (let i = 0; i < snap.docs.length; i += BATCH_SEATS) {
    const batch = db.batch();
    for (const d of snap.docs.slice(i, i + BATCH_SEATS)) {
      batch.update(d.ref, fields);
      batch.set(users(db).doc(d.id), mirror(collegeSubscription({ ...d.data(), ...fields })), { merge: true });
    }
    await batch.commit();
  }
  return snap.size;
}

export { StoreError };
