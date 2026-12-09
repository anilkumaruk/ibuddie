import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanLicense, cleanPayment, licenseState, licenseBilling, redeemBlock, newLicenseCode, normalizeLicenseCode,
  prettyCode, trustedSubscriptions, collegeSubscription, seatFields,
} from "./collegeLicense.js";
import { activePlanId, activeSubscription, collegePlan } from "./plans.js";
import { redeemCode, releaseSeat, syncSeats, seatStatus } from "./licenseStore.js";

const DAY = 86400000;
const NOW = Date.UTC(2027, 0, 10, 6);
const base = { name: "  Sri Sai  PU College ", planId: "pro", seats: "100", startsAt: NOW - DAY, expiresAt: NOW + 365 * DAY, feePerStudent: "1500" };

test("cleanLicense validates what the admin typed", () => {
  const l = cleanLicense(base);
  assert.equal(l.name, "Sri Sai PU College");
  assert.equal(l.seats, 100);
  assert.equal(l.feePerStudent, 1500);
  assert.equal(l.status, "active");
  assert.equal(cleanLicense({ ...base, startsAt: "2027-01-01", expiresAt: "2027-12-31" }).startsAt, Date.parse("2027-01-01"));
  assert.throws(() => cleanLicense({ ...base, planId: "free" }), /Starter, Pro or Elite/);
  assert.throws(() => cleanLicense({ ...base, seats: 0 }), /Seats/);
  assert.throws(() => cleanLicense({ ...base, seats: 2.5 }), /Seats/);
  assert.throws(() => cleanLicense({ ...base, expiresAt: base.startsAt }), /after the start/);
  assert.throws(() => cleanLicense({ ...base, expiresAt: NOW + 4 * 366 * DAY }), /3 years/);
  assert.throws(() => cleanLicense(base, { used: 101 }), /can't be fewer than 101/);
  assert.throws(() => cleanLicense({ ...base, name: "x" }), /college name/);
  assert.equal(cleanLicense({ ...base, feePerStudent: "" }).feePerStudent, 0);
});

test("payments, billing and state", () => {
  assert.throws(() => cleanPayment({ amount: 0 }), /amount/);
  assert.deepEqual(cleanPayment({ amount: "50000", date: "2027-01-05", note: " UTR 123 " }, NOW), { amount: 50000, date: Date.parse("2027-01-05"), method: "Bank transfer", note: "UTR 123" });
  const lic = { ...cleanLicense(base), payments: [{ amount: 50000 }, { amount: 25000.5 }] };
  assert.deepEqual(licenseBilling(lic), { due: 150000, paid: 75000.5, balance: 74999.5 });
  assert.equal(licenseState(lic, NOW), "active");
  assert.equal(licenseState({ ...lic, status: "paused" }, NOW), "paused");
  assert.equal(licenseState(lic, lic.expiresAt), "expired");
  assert.equal(licenseState(lic, lic.startsAt - 1), "upcoming");
});

test("who can join", () => {
  const lic = { ...cleanLicense(base), used: 99 };
  assert.match(redeemBlock(null, NOW), /isn't valid/);
  assert.equal(redeemBlock(lic, NOW), null);
  assert.match(redeemBlock({ ...lic, used: 100 }, NOW), /All 100 seats/);
  assert.match(redeemBlock({ ...lic, status: "paused" }, NOW), /paused/);
  assert.match(redeemBlock(lic, lic.expiresAt + 1), /ended/);
  assert.match(redeemBlock(lic, lic.startsAt - 1), /starts on/);
});

test("codes are 8 readable characters and normalise", () => {
  for (let i = 0; i < 50; i++) assert.match(newLicenseCode(), /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(normalizeLicenseCode(" abcd-2345 "), "ABCD2345");
  assert.equal(prettyCode("ABCD2345"), "ABCD-2345");
});

test("a college plan counts as that plan, never as a cancellable subscription", () => {
  const college = { active: true, expiresAt: NOW + DAY, planId: "elite", licenseId: "L1", source: "college" };
  assert.equal(activePlanId({ college }, NOW), "elite");
  assert.equal(activePlanId({ college: { ...college, active: false } }, NOW), "free");
  assert.equal(activePlanId({ college: { ...college, expiresAt: NOW - 1 } }, NOW), "free");
  assert.equal(activePlanId({ college: { ...college, planId: "free" } }, NOW), "free");
  assert.equal(activePlanId({ college: { ...college, planId: "starter" }, pro: { active: true, expiresAt: NOW + DAY } }, NOW), "pro");
  assert.equal(activeSubscription({ college }, NOW), null);
  assert.equal(collegePlan({ college }, NOW).planId, "elite");
});

test("the server swaps the profile copy for the real seat", async () => {
  const forged = { college: { active: true, expiresAt: NOW + DAY, planId: "elite" } };
  let reads = 0;
  const none = await trustedSubscriptions(forged, async () => { reads++; return null; });
  assert.equal(activePlanId(none, NOW), "free");
  const seat = { licenseId: "L1", planId: "starter", expiresAt: NOW + DAY, active: true, collegeName: "X" };
  const real = await trustedSubscriptions(forged, async () => ({ exists: true, data: () => seat }));
  assert.equal(activePlanId(real, NOW), "starter");
  await trustedSubscriptions({ pro: { active: true } }, async () => { reads++; });
  assert.equal(reads, 1); // no college copy → no extra read
});

// --- Firestore flows, against a small in-memory fake ---------------------------------
function fakeDb(seed = {}) {
  const data = structuredClone(seed);
  const merge = (a, b) => {
    const out = { ...(a || {}) };
    for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" ? merge(out[k], v) : structuredClone(v);
    return out;
  };
  const ref = (c, id) => ({
    key: `${c}/${id}`, id,
    async get() {
      const v = data[`${c}/${id}`];
      return { exists: v !== undefined, id, ref: this, data: () => structuredClone(v) };
    },
    async set(v, o) { data[this.key] = o?.merge ? merge(data[this.key], v) : structuredClone(v); },
  });
  const ops = {
    get: (r) => r.get(),
    set: (r, v, o) => { data[r.key] = o?.merge ? merge(data[r.key], v) : structuredClone(v); },
    update: (r, v) => { if (data[r.key] === undefined) throw new Error(`no doc ${r.key}`); data[r.key] = { ...data[r.key], ...structuredClone(v) }; },
    delete: (r) => { delete data[r.key]; },
  };
  const collection = (c) => ({
    doc: (id) => ref(c, id),
    where: (field, _op, value) => ({
      async get() {
        const docs = Object.keys(data).filter((k) => k.startsWith(`${c}/`) && data[k][field] === value).map((k) => ({ id: k.slice(c.length + 1), ref: ref(c, k.slice(c.length + 1)), data: () => structuredClone(data[k]) }));
        return { docs, size: docs.length };
      },
    }),
  });
  return {
    data, collection,
    runTransaction: async (fn) => fn(ops),
    batch: () => { const q = []; return { update: (r, v) => q.push(() => ops.update(r, v)), set: (r, v, o) => q.push(() => ops.set(r, v, o)), commit: async () => q.forEach((f) => f()) }; },
  };
}

const seedLicense = (extra = {}) => ({ ...cleanLicense(base), seats: 2, used: 0, code: "ABCD2345", payments: [], ...extra });

test("join with a code, take seats, refuse when full, leave", async () => {
  const db = fakeDb({ "collegeLicenses/L1": seedLicense(), "licenseCodes/ABCD2345": { licenseId: "L1" } });
  const r1 = await redeemCode(db, { uid: "s1", code: "abcd-2345", profile: { name: "Asha" }, now: NOW });
  assert.equal(r1.already, false);
  assert.equal(r1.sub.planId, "pro");
  assert.equal(db.data["collegeLicenses/L1"].used, 1);
  assert.equal(db.data["users/s1"].subscriptions.college.planId, "pro");
  assert.equal(db.data["licenseSeats/s1"].name, "Asha");

  const again = await redeemCode(db, { uid: "s1", code: "ABCD2345", now: NOW });
  assert.equal(again.already, true);
  assert.equal(db.data["collegeLicenses/L1"].used, 1); // no second seat

  await redeemCode(db, { uid: "s2", code: "ABCD2345", now: NOW });
  await assert.rejects(redeemCode(db, { uid: "s3", code: "ABCD2345", now: NOW }), /All 2 seats/);

  assert.equal((await seatStatus(db, "s1", NOW)).seat.state, "active");
  assert.equal(await releaseSeat(db, "s1", { now: NOW }), "L1");
  assert.equal(db.data["collegeLicenses/L1"].used, 1);
  assert.equal(db.data["users/s1"].subscriptions.college.active, false);
  assert.equal(db.data["licenseSeats/s1"], undefined);
  assert.equal(await releaseSeat(db, "s1", { now: NOW }), null);
});

test("wrong codes are limited per day; a live seat elsewhere must be left first", async () => {
  const db = fakeDb({
    "collegeLicenses/L1": seedLicense(), "licenseCodes/ABCD2345": { licenseId: "L1" },
    "collegeLicenses/L2": seedLicense({ name: "Other College", code: "WXYZ6789" }), "licenseCodes/WXYZ6789": { licenseId: "L2" },
  });
  await redeemCode(db, { uid: "s1", code: "ABCD2345", now: NOW });
  await assert.rejects(redeemCode(db, { uid: "s1", code: "WXYZ6789", now: NOW }), /Leave it first/);
  for (let i = 0; i < 10; i++) await assert.rejects(redeemCode(db, { uid: "s9", code: "ZZZZ9999", now: NOW }), /isn't valid/);
  await assert.rejects(redeemCode(db, { uid: "s9", code: "ABCD2345", now: NOW }), /Too many wrong codes/);
  await redeemCode(db, { uid: "s9", code: "ABCD2345", now: NOW + DAY }); // next day it works
  assert.equal(db.data["collegeLicenses/L1"].used, 2);

  // Once the first plan has ended, joining another college moves the seat.
  const later = db.data["collegeLicenses/L1"].expiresAt + 1;
  db.data["collegeLicenses/L2"].expiresAt = later + 30 * DAY;
  await redeemCode(db, { uid: "s1", code: "WXYZ6789", now: later });
  assert.equal(db.data["collegeLicenses/L1"].used, 1);
  assert.equal(db.data["licenseSeats/s1"].licenseId, "L2");
});

test("pausing or changing a plan updates every student", async () => {
  const db = fakeDb({ "collegeLicenses/L1": seedLicense(), "licenseCodes/ABCD2345": { licenseId: "L1" } });
  await redeemCode(db, { uid: "s1", code: "ABCD2345", now: NOW });
  await redeemCode(db, { uid: "s2", code: "ABCD2345", now: NOW });
  const lic = { id: "L1", ...db.data["collegeLicenses/L1"], status: "paused", planId: "elite" };
  assert.equal(await syncSeats(db, lic), 2);
  assert.deepEqual(seatFields(lic), { licenseId: "L1", planId: "elite", expiresAt: lic.expiresAt, active: false, collegeName: lic.name });
  assert.equal(db.data["users/s2"].subscriptions.college.active, false);
  assert.equal(activePlanId(db.data["users/s2"].subscriptions, NOW), "free");
  assert.deepEqual(collegeSubscription(null), { active: false, expiresAt: 0 });
});
