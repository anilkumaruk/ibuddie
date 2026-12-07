import Razorpay from "razorpay";
import { adminDb } from "../../lib/firebaseadmin.js";
import {
  videoStatRows, videoStatTotals, lastDateKeys, summarizeUsage, mergePrices, cleanAlerts,
  monthlyIncome, summarizeSubscriptions, DAY,
} from "../../lib/adminOps.js";
import { HttpError, SUBJECTS, catalogLessons, allUserRows, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// Video stats, AI costs and payments — the read-mostly numbers pages.

const AI_CONFIG = () => adminDb.collection("adminConfig").doc("ai");

export async function aiSummary(days = 30) {
  const keys = lastDateKeys(days);
  const [cfgSnap, ...daySnaps] = await adminDb.getAll(AI_CONFIG(), ...keys.map((k) => adminDb.collection("usageDaily").doc(k)));
  const cfg = cfgSnap.exists ? cfgSnap.data() : {};
  const prices = mergePrices(cfg.prices);
  const alerts = cleanAlerts(cfg.alerts);
  const docs = Object.fromEntries(daySnaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
  // alertConfig = the thresholds; alerts (from summarizeUsage) = the ones currently tripped.
  return { prices, alertConfig: alerts, ...summarizeUsage(docs, keys, prices, alerts) };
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
    return aiSummary(n);
  },

  async "ai-settings"({ prices, alerts }, admin) {
    const clean = { prices: mergePrices(prices), alerts: cleanAlerts(alerts), updatedAt: Date.now(), updatedBy: admin.email || admin.uid };
    for (const p of Object.values(clean.prices)) delete p.label;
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
