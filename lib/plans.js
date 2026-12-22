// Student subscription plans: Free, Starter, Pro, Elite.
//
// The defaults below are what students see until the team edits a plan in the admin panel
// (Plans page). Edits live in adminConfig/plans and reach the app through the CDN-cached
// GET /api/public?what=plans, merged over these defaults by mergePlans().
//
// What a plan unlocks is its AI allowance per feature (`limits`, AI_COST_PLAN_SPEC.md §2),
// enforced on the server by lib/usage.js; the pricing card lists it automatically. The feature
// list is the rest of what the card says; items marked `soon` show a "Coming soon" tag.
// Students only ever see iBuddie's own names (Spark, Mind, Voice, Genius), never model names.
//
// Firestore: users/{uid}.subscriptions.{planId} = { active, expiresAt, subscriptionId, status }.
// Older subscriptions were per AI model: "haiku" counts as Starter and "sonnet" as Pro
// until they run out.

export const PLAN_IDS = ["free", "starter", "pro", "elite"];
export const PAID_PLAN_IDS = ["starter", "pro", "elite"];
export const LEGACY_PLAN_OF = { haiku: "starter", sonnet: "pro" };
// Every key that can appear under users/{uid}.subscriptions.
export const SUBSCRIPTION_KEYS = [...PAID_PLAN_IDS, ...Object.keys(LEGACY_PLAN_OF)];
export const PLAN_TONES = ["green", "blue", "purple", "violet", "gold"];

// Metered AI features. "day" counts reset at midnight IST, "month" counts on the 1st (IST).
export const LIMIT_FEATURES = {
  fastDoubt: { period: "day", one: "iBuddie Spark doubt", many: "iBuddie Spark doubts" },
  deepDoubt: { period: "month", one: "iBuddie Mind doubt", many: "iBuddie Mind doubts" },
  mockTestLive: { period: "month", one: "fresh AI mock test", many: "fresh AI mock tests" },
  studyPlan: { period: "month", one: "AI study plan", many: "AI study plans" },
  viva: { period: "month", one: "iBuddie Voice viva", many: "iBuddie Voice vivas" },
  assistant: { period: "month", one: "iBuddie Genius check-in", many: "iBuddie Genius check-ins" },
  image: { period: "month", one: "study diagram", many: "study diagrams" },
};
export const FEATURE_IDS = Object.keys(LIMIT_FEATURES);

const L = (fastDoubt, deepDoubt, mockTestLive, studyPlan, viva, assistant, image) =>
  ({ fastDoubt, deepDoubt, mockTestLive, studyPlan, viva, assistant, image });

const f = (text, soon = false) => ({ text, soon });

export const DEFAULT_PLANS = [
  {
    id: "free", costCap: 0, name: "Free", price: 0, tone: "green", highlight: false,
    badge: "Forever free", tagline: "For every student joining iBuddie", footer: "Start learning today",
    limits: L(10, 0, 0, 0, 0, 0, 0), bankPracticePerDay: 10,
    features: [
      f("Daily 10 practice questions"), f("Basic chapter notes"),
      f("Limited previous-year questions"), f("Basic performance dashboard"), f("Daily study targets"),
      f("Access to free video lessons"),
    ],
  },
  {
    id: "starter", costCap: 80, name: "Starter", price: 199, tone: "blue", highlight: false,
    badge: "For regular learners", tagline: "For students who want structured preparation", footer: "Affordable entry plan",
    limits: L(30, 10, 30, 4, 0, 0, 5),
    features: [
      f("Everything in Free"), f("Unlimited chapter-wise practice"),
      f("Previous 5 years' PYQs"), f("Chapter-wise important questions"), 
      f("Detailed subject-wise reports"), f("Personal study planner"), f("Video lesson library"),
    ],
  },
  {
    id: "pro", costCap: 150, name: "Pro", price: 399, tone: "purple", highlight: true,
    badge: "Most popular", tagline: "For serious exam preparation", footer: "Best value for most students",
    limits: L(45, 25, 60, 8, 5, 0, 15),
    features: [
      f("Everything in Starter"), f("AI-powered explanations in simple language"),
      f("Full previous-year question bank"), f("AI-generated personalised study plans"),
      f("Smart revision recommendations"), f("Rank prediction and performance analysis"), f("Weak-topic identification"),
      f("Exam countdown and daily targets"), f("All subject-wise learning resources"), f("Advanced leaderboards", true),
    ],
  },
  {
    id: "elite", costCap: 300, name: "Elite", price: 699, tone: "violet", highlight: false,
    badge: "Premium", tagline: "For students targeting top ranks", footer: "Complete preparation experience",
    limits: L(75, 50, 60, 15, 10, 30, 30),
    features: [
      f("Everything in Pro"), f("iBuddie Genius daily check-in"),
      f("Adaptive mock tests", true), f("Advanced exam readiness analytics"), f("AI weak-area recovery plans"),
      f("Personalised revision timetable"), f("Detailed answer explanations"), f("Parent progress dashboard", true),
      f("Weekly progress reports", true), f("Priority doubt support", true), f("Special rank improvement programmes", true),
    ],
  },
];

const RANK = Object.fromEntries(PLAN_IDS.map((id, i) => [id, i]));
export const planRank = (id) => RANK[id] ?? 0;

const MAX = { name: 30, badge: 30, tagline: 120, footer: 50, feature: 120, features: 20, price: 100000, limit: 10000, costCap: 10000 };

function text(v, max) {
  return String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function intIn(v, min, max, label) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}`);
  return n;
}

// Validates one plan from the admin panel. Throws Error with a readable message.
export function cleanPlan(input, id) {
  if (!PLAN_IDS.includes(id)) throw new Error(`Unknown plan ${id}`);
  const p = input || {};
  const name = text(p.name, MAX.name);
  if (!name) throw new Error(`${id}: name is required`);
  const price = id === "free" ? 0 : intIn(p.price, 1, MAX.price, `${name} price`);
  const features = (Array.isArray(p.features) ? p.features : [])
    .map((x) => (typeof x === "string" ? { text: x } : x || {}))
    .map((x) => ({ text: text(x.text, MAX.feature), soon: Boolean(x.soon) }))
    .filter((x) => x.text);
  if (!features.length) throw new Error(`${name}: add at least one feature`);
  if (features.length > MAX.features) throw new Error(`${name}: at most ${MAX.features} features`);
  // A limit the input doesn't set keeps the built-in value — this is also how plans saved
  // before per-feature limits (limits.haiku / limits.sonnet) pick up the new allowances.
  const base = DEFAULT_PLANS.find((d) => d.id === id).limits;
  const limits = Object.fromEntries(FEATURE_IDS.map((k) => {
    const v = p.limits?.[k];
    return [k, v === undefined || v === null || v === "" ? base[k] : intIn(v, 0, MAX.limit, `${name} ${LIMIT_FEATURES[k].many} per ${LIMIT_FEATURES[k].period}`)];
  }));
  const baseCap = DEFAULT_PLANS.find((d) => d.id === id).costCap;
  const costCap = p.costCap === undefined || p.costCap === null || p.costCap === "" ? baseCap : intIn(p.costCap, 0, MAX.costCap, `${name} monthly AI cost cap`);
  return {
    id, name, price, features, limits, costCap,
    ...(id === "free" ? { bankPracticePerDay: 10 } : {}),
    tone: PLAN_TONES.includes(p.tone) ? p.tone : "gold",
    highlight: Boolean(p.highlight),
    badge: text(p.badge, MAX.badge),
    tagline: text(p.tagline, MAX.tagline),
    footer: text(p.footer, MAX.footer),
  };
}

// Stored edits ({ [id]: plan }) over the defaults → the full ordered list. A stored plan that
// no longer validates falls back to the default rather than breaking the pricing page.
export function mergePlans(stored = {}) {
  return DEFAULT_PLANS.map((d) => {
    if (!stored?.[d.id]) return d;
    try {
      return cleanPlan({ ...d, ...stored[d.id] }, d.id);
    } catch {
      return d;
    }
  });
}

export function planById(plans, id) {
  return plans.find((p) => p.id === id) || plans[0];
}

function isLive(sub, now) {
  return Boolean(sub?.active) && (!sub.expiresAt || Number(sub.expiresAt) > now);
}

// The best plan the student currently has, counting legacy per-model subscriptions, a
// college plan (subscriptions.college = { active, expiresAt, planId, … }, see
// lib/collegeLicense.js), an Exam Season Pass (subscriptions.season, lib/seasonPass.js) and a
// free trial (subscriptions.trial, lib/trial.js). The server swaps in its own copies of all
// three before calling this.
export function activePlanId(subscriptions = {}, now = Date.now()) {
  let best = "free";
  for (const key of SUBSCRIPTION_KEYS) {
    if (!isLive(subscriptions?.[key], now)) continue;
    const id = LEGACY_PLAN_OF[key] || key;
    if (planRank(id) > planRank(best)) best = id;
  }
  for (const key of ["college", "season", "trial"]) {
    const sub = subscriptions?.[key];
    if (isLive(sub, now) && PAID_PLAN_IDS.includes(sub.planId) && planRank(sub.planId) > planRank(best)) best = sub.planId;
  }
  return best;
}

// The live college plan entry, or null.
export function collegePlan(subscriptions = {}, now = Date.now()) {
  const college = subscriptions?.college;
  return isLive(college, now) && PAID_PLAN_IDS.includes(college.planId) ? college : null;
}

// The subscription entry behind the active plan (for "cancel auto-renewal"), or null.
export function activeSubscription(subscriptions = {}, now = Date.now()) {
  const planId = activePlanId(subscriptions, now);
  if (planId === "free") return null;
  const key = SUBSCRIPTION_KEYS.find((k) => (LEGACY_PLAN_OF[k] || k) === planId && isLive(subscriptions[k], now));
  return key ? { key, planId, ...subscriptions[key] } : null;
}

// The ₹ of AI a student on this plan can use in a month before iBuddie Mind doubts are
// answered by Spark and study diagrams pause until the 1st (lib/usage.js). 0 = no cap.
export function costCapOf(plan) {
  return Math.max(0, Number(plan?.costCap) || 0);
}

// A plan's allowance for a metered feature (0 = not included). Unknown features are unmetered.
export function featureLimit(plan, feature) {
  if (!LIMIT_FEATURES[feature]) return Infinity;
  return Number(plan?.limits?.[feature]) || 0;
}

// Cheapest paid plan that allows `feature` more than `used` times a period — the paywall target.
export function planForMore(plans, feature, used) {
  return plans.find((p) => p.price > 0 && featureLimit(p, feature) > used) || null;
}

// "30 iBuddie Spark doubts a day" — what the pricing card and meters say.
export function allowanceText(feature, n) {
  const f = LIMIT_FEATURES[feature];
  return `${n} ${n === 1 ? f.one : f.many} a ${f.period}`;
}

export const PLAN_LABELS = { ...Object.fromEntries(DEFAULT_PLANS.map((p) => [p.id, p.name])), haiku: "Starter (old)", sonnet: "Pro (old)" };
