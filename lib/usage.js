// Server-side AI allowance enforcement (AI_COST_PLAN_SPEC.md §2). The browser only displays
// these numbers; /api/usage (api/_routes/usage.js) is the only writer.
//
// Storage: aiUsage/{uid} — a server-only collection (like guestUsage), not users/{uid}, because
// the app writes users/{uid} from the browser and a count stored there could be reset by the
// student. Shape:
//   { day:   { key: "2026-12-08", fastDoubt: 12 },
//     month: { key: "2026-12", deepDoubt: 3, mockTestLive: 7, … },
//     lastAt: <ms of the last allowed AI request>, updatedAt }
// A period whose key isn't the current IST day/month counts as 0 and is replaced on the next
// write. Guests (Firebase anonymous) keep their lifetime question count in guestUsage/{uid}.
//
// Flow: check() before the AI call (refuses at the limit, and at most one AI request per user
// every 3 s), commit() only after the call succeeds — a failed call costs nothing.
//
// Firestore is passed in (`db`) so this file stays free of firebase-admin and testable.

import { LIMIT_FEATURES, FEATURE_IDS, featureLimit, planForMore, activePlanId, planById, costCapOf } from "./plans.js";
import { trustedSubscriptions } from "./collegeLicense.js";
import { trialCostCap } from "./trial.js";
import { guestQuota, consumeGuestQuestion, GUEST_FREE_QUESTIONS, GUEST_LIMIT_CODE, GUEST_LIMIT_TITLE, GUEST_LIMIT_SUBTITLE } from "./guestQuota.js";

export const RATE_MS = 3000;
export const MAX_QUESTION_CHARS = 4000;
// Unmetered AI generation (PYQs, important topics — bank content in phase 4): auth + rate limit only.
export const UNMETERED = "bank";

const IST_MS = 330 * 60000;
const pad = (n) => String(n).padStart(2, "0");
const ist = (now) => new Date(now + IST_MS);

export function dayKey(now = Date.now()) {
  const d = ist(now);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
export function monthKey(now = Date.now()) {
  return dayKey(now).slice(0, 7);
}
export function resetsAt(period, now = Date.now()) {
  const d = ist(now);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  return period === "day" ? Date.UTC(y, m, d.getUTCDate() + 1) - IST_MS : Date.UTC(y, m + 1, 1) - IST_MS;
}

// The app's old client-side counters: users/{uid}.counts.{haiku,sonnet}, reset when
// lastResetDate (the browser's Date#toDateString) changed. Students are in India, so that
// string is the IST date.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function istDateString(now = Date.now()) {
  const d = ist(now);
  return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCDate())} ${d.getUTCFullYear()}`;
}

// Current-period counts from a stored aiUsage doc. With no doc yet, today's legacy counts
// carry over (the migration), so nobody gets a fresh allowance mid-day from the switch.
export function currentCounts(stored, userData, now = Date.now()) {
  const dk = dayKey(now), mk = monthKey(now);
  if (!stored) {
    const legacyToday = userData?.lastResetDate === istDateString(now) ? userData?.counts || {} : {};
    const n = (v) => Math.max(0, Math.floor(Number(v) || 0));
    return { day: { key: dk, fastDoubt: n(legacyToday.haiku) }, month: { key: mk, deepDoubt: n(legacyToday.sonnet) } };
  }
  return {
    day: stored.day?.key === dk ? { ...stored.day } : { key: dk },
    month: stored.month?.key === mk ? { ...stored.month } : { key: mk },
  };
}

export function usedOf(counts, feature) {
  return Number(counts[LIMIT_FEATURES[feature].period]?.[feature]) || 0;
}

// Until the content bank (phase 4) gives Free a daily bank mock, a plan with no live-mock /
// study-plan allowance pays for one with a Spark doubt instead (decided 2026-12-08).
export function chargeFeature(plan, feature) {
  if ((feature === "mockTestLive" || feature === "studyPlan") && featureLimit(plan, feature) === 0) return "fastDoubt";
  return feature;
}

export function meter(plan, counts, feature, now = Date.now()) {
  const limit = featureLimit(plan, feature);
  const used = usedOf(counts, feature);
  const period = LIMIT_FEATURES[feature].period;
  return { used, limit, remaining: Math.max(0, limit - used), period, resetsAt: resetsAt(period, now) };
}

// The decision for one request. `feature` is what the endpoint asked for; `charge` is the
// counter commit() will move.
//
// Monthly cost cap (plan.costCap, ₹): once a student's AI this month has cost that much,
// iBuddie Mind doubts are answered by Spark (counted as a Spark doubt; body.downgrade tells
// /api/ask) and study diagrams pause until the 1st. Everything else is cheap and carries on.
export function decide({ plans, plan, counts, feature, lastAt, spent = 0, now = Date.now() }) {
  if (lastAt && now - lastAt < RATE_MS) {
    return { allowed: false, status: 429, body: { code: "RATE_LIMITED", retryAfterMs: RATE_MS - (now - lastAt) } };
  }
  if (feature === UNMETERED) return { allowed: true, body: { allowed: true, charge: null } };
  const capped = costCapOf(plan) > 0 && spent >= costCapOf(plan);
  if (capped && feature === "image") {
    return { allowed: false, status: 429, body: { code: "LIMIT_REACHED", feature: "image", plan: plan.id, limit: 0, period: "month", resetsAt: resetsAt("month", now), upgradeTo: null, paused: true } };
  }
  if (capped && feature === "deepDoubt") {
    const d = decide({ plans, plan, counts, feature: "fastDoubt", lastAt: null, spent: 0, now });
    if (d.allowed) d.body.downgrade = "fastDoubt";
    return d;
  }
  const charge = chargeFeature(plan, feature);
  const m = meter(plan, counts, charge, now);
  if (m.remaining <= 0) {
    const upgrade = planForMore(plans, charge, m.limit);
    return {
      allowed: false,
      status: 429,
      body: { code: "LIMIT_REACHED", feature: charge, plan: plan.id, limit: m.limit, period: m.period, resetsAt: m.resetsAt, upgradeTo: upgrade?.id || null },
    };
  }
  return { allowed: true, body: { allowed: true, charge, ...m } };
}

export function isMetered(feature) {
  return feature === UNMETERED || FEATURE_IDS.includes(feature);
}

// ---- Firestore operations -------------------------------------------------------------

const userRef = (db, uid) => db.collection("users").doc(uid);
const usageRef = (db, uid) => db.collection("aiUsage").doc(uid);
// On a free trial (lib/trial.js) the trial's own monthly AI budget replaces the plan's.
function withTrialCap(plan, subs, now) {
  const cap = trialCostCap(subs, now);
  return cap == null ? plan : { ...plan, costCap: cap };
}

const seatRef = (db, uid) => db.collection("licenseSeats").doc(uid);
const passRef = (db, uid) => db.collection("seasonPasses").doc(uid);
const trialRef = (db, uid) => db.collection("trials").doc(uid);
const guestRef = (db, uid) => db.collection("guestUsage").doc(uid);

export async function checkAndReserve(db, { uid, guest, feature, plans, now = Date.now() }) {
  if (guest) {
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(guestRef(db, uid));
      const data = snap.exists ? snap.data() : {};
      if (data.lastAt && now - data.lastAt < RATE_MS) {
        return { allowed: false, status: 429, body: { code: "RATE_LIMITED", retryAfterMs: RATE_MS - (now - data.lastAt) } };
      }
      // Guests are on Free, minus everything Free doesn't include.
      const charge = feature === UNMETERED ? null : chargeFeature(planById(plans, "free"), feature);
      if (charge && charge !== "fastDoubt") {
        return { allowed: false, status: 429, body: { code: "LIMIT_REACHED", feature: charge, plan: "guest", limit: 0, upgradeTo: null } };
      }
      const q = guestQuota(data.used);
      if (charge && !q.granted) return { allowed: false, status: 403, body: { error: GUEST_LIMIT_CODE, title: GUEST_LIMIT_TITLE, subtitle: GUEST_LIMIT_SUBTITLE, remaining: 0 } };
      tx.set(guestRef(db, uid), { lastAt: now }, { merge: true });
      return { allowed: true, body: { allowed: true, guest: true, charge, remaining: q.remaining } };
    });
  }

  return db.runTransaction(async (tx) => {
    const [userSnap, usageSnap] = await Promise.all([tx.get(userRef(db, uid)), tx.get(usageRef(db, uid))]);
    const userData = userSnap.exists ? userSnap.data() : {};
    const stored = usageSnap.exists ? usageSnap.data() : null;
    const subs = await trustedSubscriptions(userData.subscriptions, () => tx.get(seatRef(db, uid)), () => tx.get(passRef(db, uid)), () => tx.get(trialRef(db, uid)));
    const plan = withTrialCap(planById(plans, activePlanId(subs, now)), subs, now);
    const counts = currentCounts(stored, userData, now);
    const spent = Number(stored?.cost?.[monthKey(now)]) || 0;
    const d = decide({ plans, plan, counts, feature, lastAt: stored?.lastAt, spent, now });
    if (d.allowed) {
      tx.set(usageRef(db, uid), { ...counts, lastAt: now, updatedAt: now }, { merge: true });
      d.body.plan = plan.id; // for the cost log's by-plan totals
    }
    return d;
  });
}

export async function commit(db, { uid, guest, charge, now = Date.now() }) {
  if (!charge) return { granted: true };
  if (guest) {
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(guestRef(db, uid));
      const next = consumeGuestQuestion(snap.exists ? snap.data().used : 0);
      if (next.consumed) tx.set(guestRef(db, uid), { used: next.used, updatedAt: now }, { merge: true });
      return { granted: next.consumed, guest: true, remaining: next.remaining };
    });
  }
  if (!LIMIT_FEATURES[charge]) throw new Error(`Unknown feature ${charge}`);
  return db.runTransaction(async (tx) => {
    const [userSnap, usageSnap] = await Promise.all([tx.get(userRef(db, uid)), tx.get(usageRef(db, uid))]);
    const counts = currentCounts(usageSnap.exists ? usageSnap.data() : null, userSnap.exists ? userSnap.data() : {}, now);
    const period = LIMIT_FEATURES[charge].period;
    counts[period][charge] = (Number(counts[period][charge]) || 0) + 1;
    // Whole period maps are written (not merged field by field) so a stale period's counts
    // are dropped when its key rolls over.
    tx.set(usageRef(db, uid), { day: counts.day, month: counts.month, updatedAt: now }, { merge: true });
    return { granted: true, used: counts[period][charge] };
  });
}

// GET /api/usage: the plan and every meter, for the app's usage displays.
export async function summary(db, { uid, guest, plans, now = Date.now() }) {
  if (guest) {
    const snap = await guestRef(db, uid).get();
    const q = guestQuota(snap.exists ? snap.data().used : 0);
    return { guest: true, plan: "free", features: { fastDoubt: { used: q.used, limit: GUEST_FREE_QUESTIONS, remaining: q.remaining, period: "total", resetsAt: null } } };
  }
  const [userSnap, usageSnap] = await Promise.all([userRef(db, uid).get(), usageRef(db, uid).get()]);
  const userData = userSnap.exists ? userSnap.data() : {};
  const subs = await trustedSubscriptions(userData.subscriptions, () => seatRef(db, uid).get(), () => passRef(db, uid).get(), () => trialRef(db, uid).get());
  const plan = planById(plans, activePlanId(subs, now));
  const counts = currentCounts(usageSnap.exists ? usageSnap.data() : null, userData, now);
  const features = Object.fromEntries(FEATURE_IDS.map((f) => [f, meter(plan, counts, f, now)]));
  const interim = Object.fromEntries(["mockTestLive", "studyPlan"].map((f) => [f, chargeFeature(plan, f)]));
  return { guest: false, plan: plan.id, features, charges: interim };
}
