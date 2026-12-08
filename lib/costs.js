// AI cost tracking (AI_COST_PLAN_SPEC.md §7): what /api/usage writes after every model call,
// and the numbers the admin panel's AI costs page shows. Pure — Firestore is passed in.
//
// costDaily/{IST date} = {
//   date, calls, inr, usd,
//   tokens:    { in, out, cacheRead, cacheWrite, audioIn },
//   byFeature: { fastDoubt: { calls, inr }, … },     — the lib/ai route that ran
//   byModel:   { claude-haiku-5-5: { calls, inr, in, out, cacheRead, cacheWrite }, … }
//   byPlan:    { free: { calls, inr }, starter: …, guest: … },
// }
// aiUsage/{uid}.cost = { "2026-12": ₹ total }, .costCalls = { "2026-12": n }, .plan = last plan seen.
// (The spec suggests users/{uid}.cost; aiUsage is the server-only collection, so students
// can't edit their own totals.)

import { callCostInr, callCostUsd } from "./ai/prices.js";
import { dayKey, monthKey } from "./usage.js";

// The 65% line per student per month, in ₹ (spec §5). Free has no budget in the spec; ₹10 is
// its allowance at full use (5 Spark doubts × 30 days × ₹0.056) rounded up.
export const PLAN_BUDGET_INR = { free: 10, starter: 109, pro: 219, elite: 385 };

// Firestore map keys can't hold dots in field paths (gemini-2.5-…).
export const fieldKey = (s) => String(s || "unknown").replace(/[.~*/[\]]/g, "_").slice(0, 60);

const TOKEN_KEYS = ["in", "out", "cacheRead", "cacheWrite", "audioIn"];

// The two writes for one call. `inc` is FieldValue.increment.
export function costUpdates(inc, { uid, plan, route, model, tokens, now = Date.now() }) {
  const inr = callCostInr(model, tokens);
  const usd = callCostUsd(model, tokens);
  const t = Object.fromEntries(TOKEN_KEYS.map((k) => [k, Math.max(0, Math.floor(Number(tokens?.[k]) || 0))]));
  const date = dayKey(now);
  const month = monthKey(now);
  const planKey = fieldKey(plan || "free");
  const daily = {
    date,
    calls: inc(1),
    inr: inc(inr),
    usd: inc(usd),
    tokens: Object.fromEntries(TOKEN_KEYS.map((k) => [k, inc(t[k])])),
    byFeature: { [fieldKey(route)]: { calls: inc(1), inr: inc(inr) } },
    byModel: { [fieldKey(model)]: { calls: inc(1), inr: inc(inr), ...Object.fromEntries(TOKEN_KEYS.map((k) => [k, inc(t[k])])) } },
    byPlan: { [planKey]: { calls: inc(1), inr: inc(inr) } },
    updatedAt: now,
  };
  const student = uid ? { cost: { [month]: inc(inr) }, costCalls: { [month]: inc(1) }, plan: planKey, lastCostAt: now } : null;
  return { date, month, inr, daily, student };
}

export async function recordCost(db, inc, rec) {
  const u = costUpdates(inc, rec);
  const batch = db.batch();
  batch.set(db.collection("costDaily").doc(u.date), u.daily, { merge: true });
  if (u.student) batch.set(db.collection("aiUsage").doc(rec.uid), u.student, { merge: true });
  await batch.commit();
  return { inr: u.inr };
}

// ---- admin summary ----------------------------------------------------------------------

export const DEFAULT_COST_ALERTS = { dailyInr: 600, monthlyInr: 12000 };

// Alert thresholds in ₹. Settings saved before costs were in ₹ ({dailyUsd, monthlyUsd}) are
// converted at the old page's display rate.
export function cleanCostAlerts(a) {
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : d);
  const fromUsd = (v) => (v == null ? undefined : Number(v) * 85);
  return {
    dailyInr: num(a?.dailyInr ?? fromUsd(a?.dailyUsd), DEFAULT_COST_ALERTS.dailyInr),
    monthlyInr: num(a?.monthlyInr ?? fromUsd(a?.monthlyUsd), DEFAULT_COST_ALERTS.monthlyInr),
  };
}

function addInto(target, src) {
  for (const [k, v] of Object.entries(src || {})) {
    if (v && typeof v === "object") addInto((target[k] = target[k] || {}), v);
    else target[k] = (target[k] || 0) + (Number(v) || 0);
  }
  return target;
}

// docs: date key → costDaily doc. Returns the per-day series, today, this month (with
// breakdowns), cache hit rate and the tripped alerts.
export function summarizeCosts(docs, dateKeys, alerts, now = Date.now()) {
  const days = dateKeys.map((date) => {
    const d = docs[date] || {};
    return { date, calls: Number(d.calls) || 0, inr: Number(d.inr) || 0, byFeature: d.byFeature || {} };
  });
  const today = dayKey(now);
  const month = monthKey(now);
  const todayRow = days.find((d) => d.date === today) || { calls: 0, inr: 0 };
  const m = { calls: 0, inr: 0, tokens: {}, byFeature: {}, byModel: {}, byPlan: {} };
  for (const [date, d] of Object.entries(docs)) {
    if (!date.startsWith(month)) continue;
    m.calls += Number(d.calls) || 0;
    m.inr += Number(d.inr) || 0;
    for (const k of ["tokens", "byFeature", "byModel", "byPlan"]) addInto(m[k], d[k]);
  }
  const t = m.tokens;
  const prompt = (t.in || 0) + (t.cacheRead || 0) + (t.cacheWrite || 0);
  const alertList = [];
  if (alerts.dailyInr > 0 && todayRow.inr >= alerts.dailyInr) alertList.push({ kind: "daily", inr: todayRow.inr, limit: alerts.dailyInr });
  if (alerts.monthlyInr > 0 && m.inr >= alerts.monthlyInr) alertList.push({ kind: "monthly", inr: m.inr, limit: alerts.monthlyInr });
  return {
    days,
    today: { calls: todayRow.calls, inr: todayRow.inr },
    month: { key: month, ...m, cacheHitRate: prompt ? (t.cacheRead || 0) / prompt : null },
    alerts: alertList,
  };
}

// Cost vs revenue per plan this month. subscribers: { planId: active count }; plans: the
// merged plan list (prices). Revenue is active subscribers × today's price — an estimate.
export function planEconomics(byPlan, subscribers, plans, activeStudents) {
  return ["free", ...plans.filter((p) => p.price > 0).map((p) => p.id), "guest"].map((id) => {
    const plan = plans.find((p) => p.id === id);
    const cost = Number(byPlan?.[id]?.inr) || 0;
    const subs = id === "free" || id === "guest" ? null : subscribers?.[id] ?? null;
    const revenue = subs == null ? null : subs * (plan?.price || 0);
    return {
      plan: id,
      name: plan?.name || (id === "guest" ? "Guests" : id),
      cost,
      calls: Number(byPlan?.[id]?.calls) || 0,
      subscribers: subs,
      revenue,
      costShare: revenue ? cost / revenue : null,
      students: activeStudents?.[id] || 0,
      perStudent: activeStudents?.[id] ? cost / activeStudents[id] : null,
      budget: PLAN_BUDGET_INR[id] ?? null,
    };
  });
}

export function overBudget(plan, inr) {
  const b = PLAN_BUDGET_INR[plan];
  return b != null && inr > b;
}
