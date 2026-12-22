import Razorpay from "razorpay";
import { adminDb } from "../../lib/firebaseadmin.js";
import { PLAN_IDS, PAID_PLAN_IDS, cleanPlan, mergePlans } from "../../lib/plans.js";
import { HttpError } from "./shared.js";
import { seasonConfig, cleanSeasonConfig, saleState, salesEndAt } from "../../lib/seasonPass.js";
import { trialConfig, cleanTrialConfig } from "../../lib/trial.js";
import { logAdmin } from "./log.js";

// Subscription plans: the Plans page in the admin panel, plus the Razorpay plan lookup that
// /api/create-subscription uses.
//
// adminConfig/plans = {
//   plans:    { [planId]: plan }                       — the team's edits (lib/plans.js has the defaults)
//   razorpay: { [planId]: { planId, amount, createdAt } } — the Razorpay plan for each paid plan's price
// }
//
// Razorpay plans can't change price, so a new price gets a new Razorpay plan. Students
// already subscribed stay on the plan (and price) they signed up for until they cancel.

const CONFIG = () => adminDb.collection("adminConfig").doc("plans");

function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new HttpError(500, "Razorpay keys aren't set on the server.");
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
}

const rzpError = (e) => e?.error?.description || e?.message || "request failed";

export async function loadPlanConfig() {
  const snap = await CONFIG().get();
  const data = snap.exists ? snap.data() : {};
  return { plans: mergePlans(data.plans || {}), razorpay: data.razorpay || {}, updatedAt: data.updatedAt || null, updatedBy: data.updatedBy || null };
}

async function createRazorpayPlan(plan) {
  try {
    const created = await razorpay().plans.create({
      period: "monthly",
      interval: 1,
      item: { name: `iBuddie ${plan.name}`, amount: plan.price * 100, currency: "INR", description: plan.tagline || `iBuddie ${plan.name} plan` },
      notes: { tier: plan.id },
    });
    return { planId: created.id, amount: plan.price * 100, createdAt: Date.now() };
  } catch (e) {
    console.error("Razorpay plan create failed:", e?.error || e);
    throw new HttpError(502, `Razorpay couldn't create the ${plan.name} plan: ${rzpError(e)}`);
  }
}

// Razorpay plan id for a paid plan at its current price, creating it on first use.
export async function razorpayPlanFor(tier) {
  if (!PAID_PLAN_IDS.includes(tier)) throw new HttpError(400, "Unknown plan");
  const cfg = await loadPlanConfig();
  const plan = cfg.plans.find((p) => p.id === tier);
  const known = cfg.razorpay[tier];
  if (known?.planId && known.amount === plan.price * 100) return { plan, planId: known.planId };
  const made = await createRazorpayPlan(plan);
  await CONFIG().set({ razorpay: { [tier]: made } }, { merge: true });
  return { plan, planId: made.planId };
}

const SEASON = () => adminDb.collection("adminConfig").doc("seasonPass");
const TRIAL = () => adminDb.collection("adminConfig").doc("trial");

export const PLAN_ACTIONS = {
  // Free trial settings plus the latest trials (lib/trial.js).
  async "trial-get"() {
    const [snap, trials] = await Promise.all([
      TRIAL().get(),
      adminDb.collection("trials").orderBy("startedAt", "desc").limit(500).get(),
    ]);
    const now = Date.now();
    const list = trials.docs.map((d) => {
      const t = d.data();
      return { uid: d.id, name: t.name || "", email: t.email || "", phone: t.phone || "", planId: t.planId, startedAt: t.startedAt, expiresAt: t.expiresAt, active: Boolean(t.active) };
    });
    return {
      config: trialConfig(snap.exists ? snap.data() : null),
      trials: list.slice(0, 200),
      totals: { count: list.length, live: list.filter((t) => t.active && t.expiresAt > now).length },
    };
  },

  async "trial-save"(body, admin) {
    let cfg;
    try {
      cfg = cleanTrialConfig(body.config || {});
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    await TRIAL().set({ ...cfg, updatedAt: Date.now(), updatedBy: admin.email || admin.uid });
    await logAdmin(admin, "trial-save", "trial", cfg);
    return PLAN_ACTIONS["trial-get"]();
  },

  // Ends a student's trial early (or turns it back on). They still can't start another one.
  async "trial-revoke"(body, admin) {
    const uid = String(body.uid || "").trim();
    if (!uid || uid.includes("/")) throw new HttpError(400, "uid is required");
    const ref = adminDb.collection("trials").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, "No trial for that student.");
    const active = Boolean(body.active);
    await ref.update({ active, revokedAt: active ? null : Date.now(), revokedBy: active ? null : admin.email });
    await adminDb.collection("users").doc(uid).set({ subscriptions: { trial: { active } } }, { merge: true });
    await logAdmin(admin, active ? "trial-restore" : "trial-revoke", uid);
    return PLAN_ACTIONS["trial-get"]();
  },

  // Exam Season Pass settings plus everyone who bought one (lib/seasonPass.js).
  async "season-get"() {
    const [snap, passes] = await Promise.all([
      SEASON().get(),
      adminDb.collection("seasonPasses").orderBy("paidAt", "desc").limit(500).get(),
    ]);
    const cfg = seasonConfig(snap.exists ? snap.data() : null);
    const buyers = passes.docs.map((d) => ({ uid: d.id, ...d.data() }));
    return {
      config: cfg, sale: saleState(cfg), salesEndAt: salesEndAt(cfg),
      buyers: buyers.slice(0, 200),
      totals: { count: buyers.length, active: buyers.filter((b) => b.active && b.expiresAt > Date.now()).length, rupees: buyers.reduce((n, b) => n + (b.amount || 0), 0) / 100 },
    };
  },

  async "season-save"(body, admin) {
    let cfg;
    try {
      cfg = cleanSeasonConfig(body.config || {});
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    await SEASON().set({ ...cfg, updatedAt: Date.now(), updatedBy: admin.email || admin.uid });
    await logAdmin(admin, "season-save", "seasonPass", { enabled: cfg.enabled, price: cfg.price, endsAt: new Date(cfg.endsAt).toISOString().slice(0, 10) });
    return PLAN_ACTIONS["season-get"]();
  },

  // After refunding a pass in the Razorpay dashboard: switch it off (or back on).
  async "season-revoke"(body, admin) {
    const uid = String(body.uid || "").trim();
    if (!uid || uid.includes("/")) throw new HttpError(400, "uid is required");
    const ref = adminDb.collection("seasonPasses").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, "No pass for that student.");
    const active = Boolean(body.active);
    await ref.update({ active, revokedAt: active ? null : Date.now(), revokedBy: active ? null : admin.email });
    await adminDb.collection("users").doc(uid).set({ subscriptions: { season: { active } } }, { merge: true });
    await logAdmin(admin, active ? "season-restore" : "season-revoke", uid);
    return PLAN_ACTIONS["season-get"]();
  },


  async plans() {
    return loadPlanConfig();
  },

  // Saves every plan at once. Paid plans whose price changed get a new Razorpay plan first,
  // so a Razorpay failure leaves the old prices in place.
  async "plan-save"({ plans }, admin) {
    if (!plans || typeof plans !== "object") throw new HttpError(400, "plans is required");
    const cleaned = {};
    for (const id of PLAN_IDS) {
      try {
        cleaned[id] = cleanPlan(plans[id], id);
      } catch (e) {
        throw new HttpError(400, e.message);
      }
    }
    const before = await loadPlanConfig();
    const razorpayUpdates = {};
    for (const id of PAID_PLAN_IDS) {
      const known = before.razorpay[id];
      if (!known?.planId || known.amount !== cleaned[id].price * 100) razorpayUpdates[id] = await createRazorpayPlan(cleaned[id]);
    }
    await CONFIG().set({ plans: cleaned, razorpay: razorpayUpdates, updatedAt: Date.now(), updatedBy: admin.email || admin.uid }, { merge: true });
    const priceChanges = PAID_PLAN_IDS
      .filter((id) => before.plans.find((p) => p.id === id).price !== cleaned[id].price)
      .map((id) => `${id}: ${before.plans.find((p) => p.id === id).price}→${cleaned[id].price}`);
    await logAdmin(admin, "plans-save", "plans", { priceChanges: priceChanges.join(", ") || "none", newRazorpayPlans: Object.keys(razorpayUpdates).join(", ") || "none" });
    return { ok: true, ...(await loadPlanConfig()) };
  },

  // Back to the built-in plans (Razorpay plans already created are kept and reused when the price matches).
  async "plan-reset"(_body, admin) {
    await CONFIG().set({ plans: {}, updatedAt: Date.now(), updatedBy: admin.email || admin.uid }, { merge: true });
    // merge:true can't remove keys inside a map, so overwrite the field explicitly.
    await CONFIG().update({ plans: {} });
    await logAdmin(admin, "plans-reset", "plans");
    return { ok: true, ...(await loadPlanConfig()) };
  },
};
