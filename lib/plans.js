// Student subscription plans: Free, Starter, Pro, Elite.
//
// The defaults below are what students see until the team edits a plan in the admin panel
// (Plans page). Edits live in adminConfig/plans and reach the app through the CDN-cached
// GET /api/public?what=plans, merged over these defaults by mergePlans().
//
// What a plan actually unlocks in the app today is its daily AI doubt allowance per model
// (limits.haiku / limits.sonnet) and the natural "Pro voice". The feature list is what the
// pricing card says; items marked `soon` show a "Coming soon" tag.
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
export const LIMIT_MODELS = ["haiku", "sonnet"];

const f = (text, soon = false) => ({ text, soon });

export const DEFAULT_PLANS = [
  {
    id: "free", name: "Free", price: 0, tone: "green", highlight: false,
    badge: "Forever free", tagline: "For every student joining iBuddie", footer: "Start learning today",
    limits: { haiku: 10, sonnet: 0 },
    features: [
      f("Limited AI doubt solving"), f("Daily 10 practice questions"), f("Basic chapter notes"),
      f("Limited previous-year questions"), f("Basic performance dashboard"), f("Daily study targets"),
      f("Access to free video lessons"),
    ],
  },
  {
    id: "starter", name: "Starter", price: 199, tone: "blue", highlight: false,
    badge: "For regular learners", tagline: "For students who want structured preparation", footer: "Affordable entry plan",
    limits: { haiku: 30, sonnet: 0 },
    features: [
      f("Everything in Free"), f("30 AI doubt solutions per day"), f("Unlimited chapter-wise practice"),
      f("Previous 5 years' PYQs"), f("Chapter-wise important questions"), f("Daily mock tests"),
      f("Detailed subject-wise reports"), f("Personal study planner"), f("Video lesson library"),
    ],
  },
  {
    id: "pro", name: "Pro", price: 399, tone: "purple", highlight: true,
    badge: "Most popular", tagline: "For serious exam preparation", footer: "Best value for most students",
    limits: { haiku: 100, sonnet: 10 },
    features: [
      f("Everything in Starter"), f("Higher AI doubt-solving allowance"), f("AI-powered explanations in simple language"),
      f("Unlimited practice tests"), f("Full previous-year question bank"), f("AI-generated personalised study plans"),
      f("Smart revision recommendations"), f("Rank prediction and performance analysis"), f("Weak-topic identification"),
      f("Exam countdown and daily targets"), f("All subject-wise learning resources"), f("Advanced leaderboards", true),
    ],
  },
  {
    id: "elite", name: "Elite", price: 699, tone: "violet", highlight: false,
    badge: "Premium", tagline: "For students targeting top ranks", footer: "Complete preparation experience",
    limits: { haiku: 300, sonnet: 40 },
    features: [
      f("Everything in Pro"), f("Highest AI usage allowance"), f("AI personal learning assistant"),
      f("Adaptive mock tests", true), f("Advanced exam readiness analytics"), f("AI weak-area recovery plans"),
      f("Personalised revision timetable"), f("Detailed answer explanations"), f("Parent progress dashboard", true),
      f("Weekly progress reports", true), f("Priority doubt support", true), f("Special rank improvement programmes", true),
    ],
  },
];

const RANK = Object.fromEntries(PLAN_IDS.map((id, i) => [id, i]));
export const planRank = (id) => RANK[id] ?? 0;

const MAX = { name: 30, badge: 30, tagline: 120, footer: 50, feature: 120, features: 20, price: 100000, limit: 10000 };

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
  const limits = Object.fromEntries(LIMIT_MODELS.map((m) => [m, intIn(p.limits?.[m] ?? 0, 0, MAX.limit, `${name} ${m} doubts per day`)]));
  return {
    id, name, price, features, limits,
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

// The best plan the student currently has, counting legacy per-model subscriptions.
export function activePlanId(subscriptions = {}, now = Date.now()) {
  let best = "free";
  for (const key of SUBSCRIPTION_KEYS) {
    if (!isLive(subscriptions?.[key], now)) continue;
    const id = LEGACY_PLAN_OF[key] || key;
    if (planRank(id) > planRank(best)) best = id;
  }
  return best;
}

// The subscription entry behind the active plan (for "cancel auto-renewal"), or null.
export function activeSubscription(subscriptions = {}, now = Date.now()) {
  const planId = activePlanId(subscriptions, now);
  if (planId === "free") return null;
  const key = SUBSCRIPTION_KEYS.find((k) => (LEGACY_PLAN_OF[k] || k) === planId && isLive(subscriptions[k], now));
  return key ? { key, planId, ...subscriptions[key] } : null;
}

// Daily allowance for a model on a plan. Models without a limit (the local iBuddie model) are unlimited.
export function dailyLimit(plan, model) {
  if (!LIMIT_MODELS.includes(model)) return Infinity;
  return Number(plan?.limits?.[model]) || 0;
}

// Cheapest plan that allows `model` more than `used` times a day — what the paywall points at.
export function planForMore(plans, model, used) {
  return plans.find((p) => p.price > 0 && dailyLimit(p, model) > used) || null;
}

export const PLAN_LABELS = { ...Object.fromEntries(DEFAULT_PLANS.map((p) => [p.id, p.name])), haiku: "Haiku Pro (old)", sonnet: "Sonnet Pro (old)" };
