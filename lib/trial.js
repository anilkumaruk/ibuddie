import { PAID_PLAN_IDS, activePlanId, planRank } from "./plans.js";

// Free trial: new students get a paid plan (Elite by default) for a few days, started
// automatically on their first login. Settings live in adminConfig/trial (Admin → Plans).
// The app calls POST /api/trial { action: "start", deviceId } (api/_routes/trial.js) for an
// account created in the last NEW_ACCOUNT_DAYS, and the trial starts only if all three are new:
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
// "First login": the account was created this recently (a little slack in case the first
// attempt failed, e.g. the student closed the tab).
export const NEW_ACCOUNT_DAYS = 3;
export const isNewAccount = (createdAt, now = Date.now()) => Number(createdAt) > 0 && now - Number(createdAt) <= NEW_ACCOUNT_DAYS * DAY;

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
