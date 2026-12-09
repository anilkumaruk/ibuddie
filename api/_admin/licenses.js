import { adminDb } from "../../lib/firebaseadmin.js";
import {
  cleanLicense, cleanPayment, licenseState, licenseBilling, newLicenseCode, MAX_PAYMENTS,
} from "../../lib/collegeLicense.js";
import { releaseSeat, syncSeats } from "../../lib/licenseStore.js";
import { HttpError, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// College plans page: a college buys seats on Starter / Pro / Elite for a period, collects
// the fee from its students and pays iBuddie; students join with the college code.
// Firestore cost: the list is 1 read per licence; opening one reads its seats.

const LICENSES = () => adminDb.collection("collegeLicenses");
const CODES = () => adminDb.collection("licenseCodes");

function row(d, now = Date.now()) {
  const l = d.data();
  return {
    id: d.id, name: l.name, city: l.city || "", planId: l.planId, seats: l.seats, used: Number(l.used) || 0,
    startsAt: l.startsAt, expiresAt: l.expiresAt, status: l.status, state: licenseState(l, now),
    feePerStudent: l.feePerStudent || 0, code: l.code, contactName: l.contactName || "", contactPhone: l.contactPhone || "",
    contactEmail: l.contactEmail || "", notes: l.notes || "", createdAt: l.createdAt || null, createdBy: l.createdBy || null,
    payments: (l.payments || []).slice().sort((a, b) => (b.date || 0) - (a.date || 0)),
    ...licenseBilling(l),
  };
}

async function getLicense(id) {
  const snap = await LICENSES().doc(requireId(id)).get();
  if (!snap.exists) throw new HttpError(404, "That college plan no longer exists.");
  return snap;
}

// Reserves an unused code inside a transaction.
async function reserveCode(tx, licenseId) {
  for (let i = 0; i < 8; i++) {
    const code = newLicenseCode();
    const ref = CODES().doc(code);
    if (!(await tx.get(ref)).exists) {
      tx.set(ref, { licenseId, createdAt: Date.now() });
      return code;
    }
  }
  throw new HttpError(500, "Couldn't make a new code. Please try again.");
}

function clean(body, used) {
  try {
    return cleanLicense(body, { used });
  } catch (e) {
    throw new HttpError(400, e.message);
  }
}

export const LICENSE_ACTIONS = {
  async licenses() {
    const snap = await LICENSES().get();
    const now = Date.now();
    const rows = snap.docs.map((d) => row(d, now));
    const order = { active: 0, upcoming: 1, paused: 2, expired: 3 };
    rows.sort((a, b) => order[a.state] - order[b.state] || a.name.localeCompare(b.name));
    const live = rows.filter((r) => r.state === "active");
    return {
      licenses: rows,
      totals: {
        live: live.length,
        seats: live.reduce((s, r) => s + r.seats, 0),
        used: live.reduce((s, r) => s + r.used, 0),
        due: rows.reduce((s, r) => s + r.due, 0),
        paid: rows.reduce((s, r) => s + r.paid, 0),
      },
    };
  },

  async "license-detail"({ id }) {
    const snap = await getLicense(id);
    const seatSnap = await adminDb.collection("licenseSeats").where("licenseId", "==", snap.id).get();
    const students = seatSnap.docs.map((d) => {
      const s = d.data();
      return { uid: d.id, name: s.name || "", email: s.email || "", phone: s.phone || "", joinedAt: s.joinedAt || null };
    }).sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0));
    return { license: row(snap), students };
  },

  // Create (no id) or edit a college plan.
  async "license-save"(body, admin) {
    const now = Date.now();
    if (!body.id) {
      const fields = clean(body, 0);
      const ref = LICENSES().doc();
      const code = await adminDb.runTransaction(async (tx) => {
        const c = await reserveCode(tx, ref.id);
        tx.set(ref, { ...fields, code: c, used: 0, payments: [], createdAt: now, createdBy: admin.email || admin.uid, updatedAt: now });
        return c;
      });
      await logAdmin(admin, "license-create", ref.id, { name: fields.name, planId: fields.planId, seats: fields.seats, code });
      return { ok: true, id: ref.id };
    }

    const snap = await getLicense(body.id);
    const before = snap.data();
    const fields = clean({ ...body, status: body.status ?? before.status }, Number(before.used) || 0);
    await snap.ref.update({ ...fields, updatedAt: now, updatedBy: admin.email || admin.uid });
    const lic = { id: snap.id, ...before, ...fields };
    const touchesSeats = ["planId", "expiresAt", "status", "name"].some((k) => before[k] !== fields[k]);
    const synced = touchesSeats ? await syncSeats(adminDb, lic) : 0;
    await logAdmin(admin, "license-edit", snap.id, {
      name: fields.name, changes: Object.keys(fields).filter((k) => before[k] !== fields[k]).join(", ") || "none", studentsUpdated: synced,
    });
    return { ok: true, id: snap.id, studentsUpdated: synced };
  },

  async "license-status"({ id, status }, admin) {
    if (!["active", "paused"].includes(status)) throw new HttpError(400, "status must be active or paused");
    const snap = await getLicense(id);
    await snap.ref.update({ status, updatedAt: Date.now(), updatedBy: admin.email || admin.uid });
    const synced = await syncSeats(adminDb, { id: snap.id, ...snap.data(), status });
    await logAdmin(admin, status === "paused" ? "license-pause" : "license-resume", snap.id, { name: snap.data().name, studentsUpdated: synced });
    return { ok: true, studentsUpdated: synced };
  },

  // A new code (e.g. the old one was shared outside the college). Students who already
  // joined keep their seats; only the old code stops working.
  async "license-code"({ id }, admin) {
    const snap = await getLicense(id);
    const old = snap.data().code;
    const code = await adminDb.runTransaction(async (tx) => {
      const c = await reserveCode(tx, snap.id);
      if (old) tx.delete(CODES().doc(old));
      tx.update(snap.ref, { code: c, updatedAt: Date.now() });
      return c;
    });
    await logAdmin(admin, "license-code", snap.id, { name: snap.data().name });
    return { ok: true, code };
  },

  async "license-payment"({ id, ...input }, admin) {
    const snap = await getLicense(id);
    let payment;
    try {
      payment = cleanPayment(input);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const list = snap.data().payments || [];
    if (list.length >= MAX_PAYMENTS) throw new HttpError(400, "This plan has too many payments recorded.");
    const entry = { id: LICENSES().doc().id, ...payment, by: admin.email || admin.uid, at: Date.now() };
    await snap.ref.update({ payments: [...list, entry], updatedAt: Date.now() });
    await logAdmin(admin, "license-payment", snap.id, { name: snap.data().name, amount: payment.amount });
    return { ok: true };
  },

  async "license-payment-delete"({ id, paymentId }, admin) {
    const snap = await getLicense(id);
    const list = snap.data().payments || [];
    const gone = list.find((p) => p.id === paymentId);
    if (!gone) throw new HttpError(404, "That payment is already gone.");
    await snap.ref.update({ payments: list.filter((p) => p.id !== paymentId), updatedAt: Date.now() });
    await logAdmin(admin, "license-payment-delete", snap.id, { name: snap.data().name, amount: gone.amount });
    return { ok: true };
  },

  async "license-remove-student"({ id, uid }, admin) {
    const snap = await getLicense(id);
    const freed = await releaseSeat(adminDb, requireId(uid, "uid"), { licenseId: snap.id });
    if (!freed) throw new HttpError(404, "That student isn't on this plan any more.");
    await logAdmin(admin, "license-remove-student", snap.id, { name: snap.data().name, uid });
    return { ok: true };
  },

  // Only an empty plan can be deleted; one with students is paused instead, so nobody
  // loses access by accident.
  async "license-delete"({ id }, admin) {
    const snap = await getLicense(id);
    const l = snap.data();
    if ((Number(l.used) || 0) > 0) throw new HttpError(409, `${l.used} students are on this plan. Pause it instead, or remove the students first.`);
    await adminDb.runTransaction(async (tx) => {
      if (l.code) tx.delete(CODES().doc(l.code));
      tx.delete(snap.ref);
    });
    await logAdmin(admin, "license-delete", snap.id, { name: l.name });
    return { ok: true };
  },
};
