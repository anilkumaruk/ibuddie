import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PLANS, planById } from "./plans.js";
import { dayKey, monthKey, resetsAt, istDateString, currentCounts, decide, chargeFeature, checkAndReserve, commit, summary, RATE_MS } from "./usage.js";

// 2026-12-07 23:30 IST = 18:00 UTC.
const LATE = Date.UTC(2026, 11, 7, 18, 0);
const plans = DEFAULT_PLANS;

test("IST day/month keys and reset times", () => {
  assert.equal(dayKey(LATE), "2026-12-07");
  assert.equal(dayKey(LATE + 31 * 60000), "2026-12-08"); // past IST midnight, still Dec 7 in UTC
  assert.equal(monthKey(Date.UTC(2026, 10, 30, 19)), "2026-12"); // Nov 30 19:00 UTC = Dec 1 00:30 IST
  assert.equal(resetsAt("day", LATE), Date.UTC(2026, 11, 7, 18, 30));
  assert.equal(resetsAt("month", LATE), Date.UTC(2026, 11, 31, 18, 30));
  assert.equal(istDateString(LATE), "Mon Dec 07 2026");
});

test("stale periods count as zero; legacy counts carry over only for today", () => {
  const stored = { day: { key: "2026-12-06", fastDoubt: 9 }, month: { key: "2026-12", deepDoubt: 3 } };
  assert.deepEqual(currentCounts(stored, {}, LATE), { day: { key: "2026-12-07" }, month: { key: "2026-12", deepDoubt: 3 } });
  const legacy = { lastResetDate: "Mon Dec 07 2026", counts: { haiku: 4, sonnet: 2 } };
  assert.deepEqual(currentCounts(null, legacy, LATE), { day: { key: "2026-12-07", fastDoubt: 4 }, month: { key: "2026-12", deepDoubt: 2 } });
  assert.deepEqual(currentCounts(null, { ...legacy, lastResetDate: "Sun Dec 06 2026" }, LATE).day, { key: "2026-12-07", fastDoubt: 0 });
});

test("Free: the 11th Spark doubt of the IST day is refused with an upgrade target", () => {
  const free = planById(plans, "free");
  const counts = { day: { key: dayKey(LATE), fastDoubt: 10 }, month: { key: monthKey(LATE) } };
  const d = decide({ plans, plan: free, counts, feature: "fastDoubt", now: LATE });
  assert.equal(d.allowed, false);
  assert.equal(d.status, 429);
  assert.equal(d.body.code, "LIMIT_REACHED");
  assert.equal(d.body.upgradeTo, "starter");
  assert.equal(d.body.resetsAt, resetsAt("day", LATE));
  assert.equal(decide({ plans, plan: free, counts: { ...counts, day: { key: dayKey(LATE), fastDoubt: 9 } }, feature: "fastDoubt", now: LATE }).allowed, true);
  assert.equal(decide({ plans, plan: free, counts, feature: "deepDoubt", now: LATE }).body.code, "LIMIT_REACHED");
});

test("rate limit, unmetered and interim charges", () => {
  const pro = planById(plans, "pro");
  const counts = currentCounts({}, {}, LATE);
  assert.equal(decide({ plans, plan: pro, counts, feature: "fastDoubt", lastAt: LATE - 1000, now: LATE }).body.code, "RATE_LIMITED");
  assert.equal(decide({ plans, plan: pro, counts, feature: "fastDoubt", lastAt: LATE - RATE_MS, now: LATE }).allowed, true);
  assert.deepEqual(decide({ plans, plan: pro, counts, feature: "bank", now: LATE }).body, { allowed: true, charge: null });
  assert.equal(chargeFeature(planById(plans, "free"), "mockTestLive"), "fastDoubt");
  assert.equal(chargeFeature(pro, "mockTestLive"), "mockTestLive");
  assert.equal(chargeFeature(pro, "viva"), "viva");
});

// Minimal in-memory Firestore: collection().doc() with get/set(merge) and runTransaction.
function fakeDb(seed = {}) {
  const data = structuredClone(seed);
  const ref = (c, id) => ({
    key: `${c}/${id}`,
    async get() {
      const v = data[`${c}/${id}`];
      return { exists: v !== undefined, data: () => structuredClone(v) };
    },
  });
  const set = (r, v, opts) => (data[r.key] = opts?.merge ? { ...(data[r.key] || {}), ...structuredClone(v) } : structuredClone(v));
  return {
    data,
    collection: (c) => ({ doc: (id) => ref(c, id) }),
    runTransaction: async (fn) => fn({ get: (r) => r.get(), set }),
  };
}

test("check → commit round trip for a Free student, with migration and rate limit", async () => {
  const db = fakeDb({ "users/u1": { lastResetDate: istDateString(LATE), counts: { haiku: 8 } } });
  const who = { uid: "u1", guest: false, plans };
  const c1 = await checkAndReserve(db, { ...who, feature: "fastDoubt", now: LATE });
  assert.equal(c1.allowed, true);
  assert.equal(c1.body.remaining, 2); // 8 of 10 already used before the switch
  assert.equal((await checkAndReserve(db, { ...who, feature: "fastDoubt", now: LATE + 500 })).body.code, "RATE_LIMITED");
  await commit(db, { ...who, charge: c1.body.charge, now: LATE + 1000 });
  assert.equal(db.data["aiUsage/u1"].day.fastDoubt, 9);
  // Interim: a Free mock test costs a Spark doubt.
  const c2 = await checkAndReserve(db, { ...who, feature: "mockTestLive", now: LATE + 5000 });
  assert.equal(c2.body.charge, "fastDoubt");
  await commit(db, { ...who, charge: c2.body.charge, now: LATE + 6000 });
  const c3 = await checkAndReserve(db, { ...who, feature: "fastDoubt", now: LATE + 10000 });
  assert.equal(c3.body.code, "LIMIT_REACHED");
  // After IST midnight the day allowance is back.
  const next = LATE + 3600000;
  assert.equal((await checkAndReserve(db, { ...who, feature: "fastDoubt", now: next })).body.remaining, 10);
  const s = await summary(db, { ...who, now: next });
  assert.equal(s.plan, "free");
  assert.equal(s.features.fastDoubt.used, 0);
  assert.equal(s.charges.mockTestLive, "fastDoubt");
});

test("paid plan monthly counter and viva lock", async () => {
  const db = fakeDb({ "users/p": { subscriptions: { pro: { active: true, expiresAt: LATE + 1e9 } } } });
  const who = { uid: "p", guest: false, plans };
  const c = await checkAndReserve(db, { ...who, feature: "deepDoubt", now: LATE });
  assert.equal(c.body.remaining, 25);
  await commit(db, { ...who, charge: "deepDoubt", now: LATE });
  assert.equal(db.data["aiUsage/p"].month.deepDoubt, 1);
  const starter = fakeDb({ "users/s": { subscriptions: { starter: { active: true, expiresAt: LATE + 1e9 } } } });
  const v = await checkAndReserve(starter, { uid: "s", guest: false, plans, feature: "viva", now: LATE });
  assert.equal(v.body.code, "LIMIT_REACHED");
  assert.equal(v.body.upgradeTo, "pro");
});

test("guests: lifetime allowance, no Mind", async () => {
  const db = fakeDb({ "guestUsage/g": { used: 1 } });
  const who = { uid: "g", guest: true, plans };
  assert.equal((await checkAndReserve(db, { ...who, feature: "deepDoubt", now: LATE })).body.code, "LIMIT_REACHED");
  const c = await checkAndReserve(db, { ...who, feature: "fastDoubt", now: LATE });
  assert.equal(c.allowed, true);
  assert.deepEqual(await commit(db, { ...who, charge: "fastDoubt", now: LATE }), { granted: true, guest: true, remaining: 0 });
  const out = await checkAndReserve(db, { ...who, feature: "fastDoubt", now: LATE + RATE_MS });
  assert.equal(out.status, 403);
  assert.equal(out.body.error, "guest_limit_reached");
});

test("a college plan only counts when the server-side seat exists", async () => {
  const college = { active: true, expiresAt: LATE + 1e9, planId: "elite", licenseId: "L1" };
  const forged = fakeDb({ "users/c": { subscriptions: { college } } });
  assert.equal((await summary(forged, { uid: "c", guest: false, plans, now: LATE })).plan, "free");
  const real = fakeDb({ "users/c": { subscriptions: { college } }, "licenseSeats/c": { licenseId: "L1", planId: "pro", expiresAt: LATE + 1e9, active: true } });
  assert.equal((await summary(real, { uid: "c", guest: false, plans, now: LATE })).plan, "pro");
  const c = await checkAndReserve(real, { uid: "c", guest: false, plans, feature: "deepDoubt", now: LATE });
  assert.equal(c.allowed, true);
  assert.equal(c.body.plan, "pro");
});
