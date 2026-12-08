import Razorpay from "razorpay";
import { FieldPath } from "firebase-admin/firestore";
import { adminDb } from "../../lib/firebaseadmin.js";
import {
  videoStatRows, videoStatTotals, lastDateKeys, istDateKey, monthlyIncome, summarizeSubscriptions, DAY,
} from "../../lib/adminOps.js";
import { summarizeCosts, cleanCostAlerts, planEconomics, overBudget, PLAN_BUDGET_INR } from "../../lib/costs.js";
import { mergePlans, SUBSCRIPTION_KEYS, LEGACY_PLAN_OF } from "../../lib/plans.js";
import { FX_INR } from "../../lib/ai/prices.js";
import { HttpError, SUBJECTS, catalogLessons, allUserRows, requireId, countWhere } from "./shared.js";
import { logAdmin } from "./log.js";

// Video stats, AI costs and payments — the read-mostly numbers pages.

const AI_CONFIG = () => adminDb.collection("adminConfig").doc("ai");

// costDaily for the last `days` days plus every day of this month, so the month totals are
// complete whatever range the page shows. Used by the sidebar badge and the Overview too, so
// it stays to one batched read.
export async function aiSummary(days = 30, now = Date.now()) {
  const keys = lastDateKeys(days, now);
  const monthStart = `${istDateKey(now).slice(0, 7)}-01`;
  const monthKeys = lastDateKeys(31, now).filter((k) => k >= monthStart);
  const allKeys = [...new Set([...monthKeys, ...keys])];
  const [cfgSnap, ...daySnaps] = await adminDb.getAll(AI_CONFIG(), ...allKeys.map((k) => adminDb.collection("costDaily").doc(k)));
  const alerts = cleanCostAlerts(cfgSnap.exists ? cfgSnap.data().alerts : null);
  const docs = Object.fromEntries(daySnaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
  // alertConfig = the thresholds; alerts = the ones currently tripped.
  return { alertConfig: alerts, ...summarizeCosts(docs, keys, alerts, now) };
}

// The AI costs page's per-student and per-plan numbers for this month (spec §7.3–7.4).
async function aiEconomics(month) {
  const [studentsSnap, subCounts, plansSnap, users] = await Promise.all([
    adminDb.collection("aiUsage").where(new FieldPath("cost", month), ">", 0).select("cost", "costCalls", "plan").get(),
    Promise.all(SUBSCRIPTION_KEYS.map((k) => countWhere(adminDb.collection("users").where(`subscriptions.${k}.active`, "==", true)).catch(() => null))),
    adminDb.collection("adminConfig").doc("plans").get(),
    allUserRows().catch(() => []),
  ]);
  const plans = mergePlans(plansSnap.exists ? plansSnap.data().plans || {} : {});
  const subscribers = {};
  SUBSCRIPTION_KEYS.forEach((k, i) => {
    const id = LEGACY_PLAN_OF[k] || k;
    if (subCounts[i] != null) subscribers[id] = (subscribers[id] || 0) + subCounts[i];
  });
  const byUid = Object.fromEntries(users.map((u) => [u.uid, u]));
  const students = studentsSnap.docs.map((d) => {
    const v = d.data();
    const plan = v.plan || "free";
    const inr = Number(v.cost?.[month]) || 0;
    const u = byUid[d.id];
    return { uid: d.id, plan, inr, calls: Number(v.costCalls?.[month]) || 0, name: u?.name || u?.email || u?.phone || (plan === "guest" ? "Guest" : null), over: overBudget(plan, inr) };
  }).sort((a, b) => b.inr - a.inr);
  const activeStudents = students.reduce((acc, s) => ({ ...acc, [s.plan]: (acc[s.plan] || 0) + 1 }), {});
  return { plans, subscribers, activeStudents, studentCount: students.length, top: students.slice(0, 20), overBudget: students.filter((s) => s.over).slice(0, 50) };
}
function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new HttpError(503, "RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET aren't set on the server.");
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
}

// Razorpay lists 100 at a time, newest first.
async function listAll(fetchPage, maxPages) {
  const out = [];
  for (let i = 0; i < maxPages; i++) {
    const page = await fetchPage({ count: 100, skip: i * 100 });
    out.push(...(page.items || []));
    if ((page.items || []).length < 100) break;
  }
  return out;
}

export const STATS_ACTIONS = {
  async "video-stats"() {
    const [lessons, ...snaps] = await Promise.all([catalogLessons(), ...SUBJECTS.map((s) => adminDb.collection("videoStats").doc(s).get())]);
    const bySubject = Object.fromEntries(snaps.map((s, i) => [SUBJECTS[i], s.exists ? s.data() : {}]));
    const rows = videoStatRows(bySubject, lessons);
    return { rows, totals: videoStatTotals(rows) };
  },

  async "ai-usage"({ days }) {
    const n = Math.min(Math.max(Number(days) || 30, 7), 90);
    const summary = await aiSummary(n);
    const econ = await aiEconomics(summary.month.key);
    return {
      ...summary,
      fxInr: FX_INR,
      budgets: PLAN_BUDGET_INR,
      byPlan: planEconomics(summary.month.byPlan, econ.subscribers, econ.plans, econ.activeStudents),
      studentCount: econ.studentCount,
      perStudent: econ.studentCount ? summary.month.inr / econ.studentCount : null,
      top: econ.top,
      overBudget: econ.overBudget,
    };
  },

  async "ai-settings"({ alerts }, admin) {
    const clean = { alerts: cleanCostAlerts(alerts), updatedAt: Date.now(), updatedBy: admin.email || admin.uid };
    await AI_CONFIG().set(clean);
    await logAdmin(admin, "ai-settings", null, clean.alerts);
    return { ok: true };
  },

  async payments() {
    const rp = razorpay();
    const sixMonthsAgo = Math.floor((Date.now() - 190 * DAY) / 1000);
    let subs, payments;
    try {
      [subs, payments] = await Promise.all([
        listAll((p) => rp.subscriptions.all(p), 5),
        listAll((p) => rp.payments.all({ ...p, from: sixMonthsAgo }), 20),
      ]);
    } catch (e) {
      console.error("Razorpay list failed:", e?.error || e);
      throw new HttpError(502, `Razorpay said: ${e?.error?.description || e.message || "request failed"}`);
    }
    const planTiers = {};
    if (process.env.RAZORPAY_HAIKU_PLAN_ID) planTiers[process.env.RAZORPAY_HAIKU_PLAN_ID] = "haiku";
    if (process.env.RAZORPAY_SONNET_PLAN_ID) planTiers[process.env.RAZORPAY_SONNET_PLAN_ID] = "sonnet";
    const planCfg = await adminDb.collection("adminConfig").doc("plans").get();
    for (const [tier, p] of Object.entries(planCfg.exists ? planCfg.data().razorpay || {} : {})) if (p?.planId) planTiers[p.planId] = tier;
    const summary = summarizeSubscriptions(subs, planTiers);
    const users = Object.fromEntries((await allUserRows()).map((u) => [u.uid, u]));
    summary.rows = summary.rows.map((r) => ({ ...r, student: users[r.uid]?.name || users[r.uid]?.email || users[r.uid]?.phone || null }));
    return {
      ...summary,
      income: monthlyIncome(payments, 6),
      recentPayments: payments.slice(0, 25).map((p) => ({
        id: p.id, amount: (p.amount || 0) / 100, refunded: (p.amount_refunded || 0) / 100, status: p.status, method: p.method,
        createdAt: (p.created_at || 0) * 1000, email: p.email || null, subscriptionId: p.subscription_id || null,
      })),
      truncated: payments.length >= 2000,
    };
  },

  async "payment-cancel"({ subscriptionId }, admin) {
    const id = requireId(subscriptionId, "subscriptionId");
    try {
      // At cycle end: the student keeps what they paid for; the webhook ends access then.
      await razorpay().subscriptions.cancel(id, true);
    } catch (e) {
      throw new HttpError(502, `Razorpay said: ${e?.error?.description || e.message || "request failed"}`);
    }
    await logAdmin(admin, "payment-cancel", id);
    return { ok: true };
  },
};
