import { PAID_PLAN_IDS, activePlanId, planRank } from "./plans.js";

// Free trial: a paid plan (Elite by default) for a few days, once per person. Settings live
// in adminConfig/trial (Admin → Plans). POST /api/trial { action: "start", deviceId } starts
// it (api/_routes/trial.js), and only if all three are new:
//
//   trials/{uid}            the account (the record the server trusts, like seasonPasses)
//   trialClaims/{sha256}    the email (Gmail dots and +tags folded) or, for phone logins, the number
//   trialDevices/{sha256}   the browser's random device id (localStorage + cookie, src/trial.js)
//
// The app shows users/{uid}.subscriptions.trial; the server swaps in trials/{uid} before
// trusting it (trustedSubscriptions in lib/collegeLicense.js). While the trial is what gives
// the student their plan, its own monthly AI cost cap applies (trialCostCap), so a week of
// Elite can't burn through Elite's whole month.

export const TRIAL_DEFAULTS = { enabled: true, planId: "elite", days: 7, costCap: 100 };
const DAY = 86400000;

export function cleanTrialConfig(input = {}) {
  const planId = String(input.planId || "");
  if (!PAID_PLAN_IDS.includes(planId)) throw new Error("Pick a paid plan for the trial.");
  const days = Math.round(Number(input.days));
  if (!(days >= 1 && days <= 31)) throw new Error("Trial length must be 1–31 days.");
  const costCap = Math.round(Number(input.costCap));
  if (!(costCap >= 0 && costCap <= 5000)) throw new Error("Trial AI budget must be ₹0–5000 (0 = the plan's own cap).");
  return { enabled: Boolean(input.enabled), planId, days, costCap };
}

export const trialConfig = (stored) => ({ ...TRIAL_DEFAULTS, ...(stored || {}) });

// What every student may see (GET /api/public?what=plans).
export function publicTrial(stored) {
  const cfg = trialConfig(stored);
  return cfg.enabled ? { on: true, planId: cfg.planId, days: cfg.days } : { on: false };
}

// One email = one trial: case, Gmail's dots and any "+tag" don't make a new address.
export function normalizeEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return "";
  let local = email.slice(0, at).split("+")[0];
  let domain = email.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return local ? `${local}@${domain}` : "";
}

// The person behind a Firebase ID token: their email if they have one, else their phone.
export function trialIdentity(token = {}) {
  const email = normalizeEmail(token.email);
  if (email) return `email:${email}`;
  const phone = String(token.phone_number || "").replace(/[^\d]/g, "").slice(-10);
  return phone.length === 10 ? `phone:${phone}` : "";
}

export const cleanDeviceId = (v) => (/^[A-Za-z0-9_-]{16,64}$/.test(String(v || "")) ? String(v) : "");

export function trialRecord(cfg, now = Date.now()) {
  return { planId: cfg.planId, startedAt: now, expiresAt: now + cfg.days * DAY, active: true, costCap: cfg.costCap };
}

// The trial record → the subscriptions.trial entry activePlanId understands.
export function trialSubscription(rec) {
  return { active: Boolean(rec.active), planId: rec.planId, expiresAt: Number(rec.expiresAt) || 0, startedAt: rec.startedAt || 0, costCap: Number(rec.costCap) || 0, source: "trial" };
}

// The trial's own monthly AI cap (₹) when the trial is what gives the student their plan;
// null otherwise (then the plan's cap applies). 0 = use the plan's.
export function trialCostCap(subs = {}, now = Date.now()) {
  const t = subs?.trial;
  if (!t || !(Number(t.costCap) > 0)) return null;
  const without = { ...subs };
  delete without.trial;
  return planRank(activePlanId(subs, now)) > planRank(activePlanId(without, now)) ? Number(t.costCap) : null;
}
