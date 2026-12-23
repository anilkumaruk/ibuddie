// Admin → Funnel and the student panel's plan history. Pure: the admin routes read Firestore
// and pass the docs in.
//
// Funnel for students who signed up in a window (Firebase Auth rows, guests left out). Each step
// counts students who did it at least once, as a share of sign-ups; steps aren't strictly in
// order (someone can pay without taking a test).

import { PLAN_LABELS } from "./plans.js";

const DAY = 86400000;

export const FUNNEL_STEPS = [
  { key: "signedUp", label: "Signed up" },
  { key: "cameBack", label: "Came back after the first day" },
  { key: "usedAi", label: "Asked a doubt or used AI" },
  { key: "tookTest", label: "Took a mock test" },
  { key: "trial", label: "Started the free trial" },
  { key: "paid", label: "Paid" },
];

// Has this student ever paid? Razorpay subscriptions carry a subscriptionId (written only after a
// verified payment); a Season Pass doc has paidAt.
export function hasPaid(user, seasonPass) {
  const subs = user?.subscriptions || {};
  if (Object.values(subs).some((s) => s?.subscriptionId)) return true;
  return Boolean(seasonPass?.paidAt);
}

// rows: userRow()s; docs: Map uid → { user, usage, trial, season } (any may be missing).
export function funnel(rows, docs, { now = Date.now(), days = 30 } = {}) {
  const from = days ? now - days * DAY : 0;
  const cohort = (rows || []).filter((r) => r.method !== "Guest" && (r.createdAt || 0) >= from);
  const counts = Object.fromEntries(FUNNEL_STEPS.map((s) => [s.key, 0]));
  for (const r of cohort) {
    const d = docs.get(r.uid) || {};
    const calls = Object.values(d.usage?.costCalls || {}).reduce((a, n) => a + (Number(n) || 0), 0);
    counts.signedUp++;
    if (r.lastSeenAt && r.createdAt && r.lastSeenAt - r.createdAt > DAY) counts.cameBack++;
    if (calls > 0 || Number(d.user?.totalDoubtsAsked) > 0) counts.usedAi++;
    if (Number(d.user?.totalTestsCompleted) > 0) counts.tookTest++;
    if (d.trial?.startedAt) counts.trial++;
    if (hasPaid(d.user, d.season)) counts.paid++;
  }
  const n = counts.signedUp;
  return {
    days,
    steps: FUNNEL_STEPS.map((s) => ({ ...s, count: counts[s.key], pct: n ? Math.round((counts[s.key] / n) * 100) : 0 })),
  };
}

// One line per plan the student has or had, newest first, for the student panel.
export function planHistory({ subscriptions = {}, trial = null, season = null }, now = Date.now()) {
  const out = [];
  const state = (active, expiresAt) => (active && Number(expiresAt) > now ? "active" : "ended");
  if (trial?.startedAt) {
    out.push({
      kind: "Free trial",
      plan: PLAN_LABELS[trial.planId] || trial.planId || "",
      from: trial.startedAt,
      until: trial.expiresAt || null,
      state: state(trial.active, trial.expiresAt),
    });
  }
  if (season?.paidAt) {
    out.push({
      kind: "Season Pass",
      plan: PLAN_LABELS[season.planId] || season.planId || "",
      from: season.paidAt,
      until: season.expiresAt || null,
      state: state(season.active, season.expiresAt),
      amount: season.amount ? Number(season.amount) / 100 : null,
    });
  }
  for (const [key, s] of Object.entries(subscriptions || {})) {
    if (!s || key === "trial" || key === "season") continue;
    const kind = key === "college" ? "College seat"
      : s.subscriptionId ? "Monthly (Razorpay)"
      : s.grantedBy ? "Given by the team"
      : "Plan";
    out.push({
      kind,
      plan: PLAN_LABELS[s.planId || key] || s.planId || key,
      from: s.grantedAt || s.startsAt || null,
      until: Number(s.expiresAt) || null,
      state: state(s.active, s.expiresAt),
      status: s.status && !["active", "admin_grant"].includes(s.status) ? String(s.status).replace(/^subscription\./, "") : null,
      by: s.grantedBy || null,
    });
  }
  const at = (x) => x.from || x.until || 0;
  return out.sort((a, b) => (a.state === b.state ? at(b) - at(a) : a.state === "active" ? -1 : 1));
}
