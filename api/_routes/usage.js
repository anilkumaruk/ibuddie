// AI allowance (AI_COST_PLAN_SPEC.md §2). Node runtime: it needs firebase-admin, which the
// edge AI functions can't load, so they call it over HTTP (lib/ai/gate.js).
//
//   GET  /api/usage                              → { plan, features: { fastDoubt: { used, limit, remaining, period, resetsAt }, … } }
//   POST /api/usage { action: "check", feature } → 200 { allowed, charge, remaining, … }
//                                                  429 { code: "LIMIT_REACHED", feature, plan, resetsAt, upgradeTo }
//                                                  429 { code: "RATE_LIMITED", retryAfterMs }
//                                                  403 guest out of questions (same body as before)
//   POST /api/usage { action: "commit", charge } → 200 { granted, … }
//   POST /api/usage { action: "log", plan, route, model, tokens } → 200 { inr }
//        Server-to-server only (the X-Usage-Key header, lib/usageKey.js): the edge AI
//        functions report every model call's token counts; the ₹ cost is computed here.
//
// Both POST actions are safe to expose to the browser with the student's own token: "check"
// only refuses or stamps the rate limit, and "commit" only ever moves a count up. There is no
// way to lower a count.
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { readBearerToken, isAnonymousToken, USAGE_KEY_HEADER, GUEST_LIMIT_CODE } from "../../lib/guestQuota.js";
import { usageKeyValid } from "../../lib/usageKey.js";
import { recordCost } from "../../lib/costs.js";
import { recordActivity, recordLimitHit } from "../../lib/activity.js";
import { PRICES } from "../../lib/ai/prices.js";
import { ROUTES } from "../../lib/ai/models.js";
import { mergePlans, FEATURE_IDS } from "../../lib/plans.js";
import { checkAndReserve, commit, summary, isMetered } from "../../lib/usage.js";

// Admin plan edits (adminConfig/plans) change limits; a short cache keeps that to one read a minute.
let plansCache = { at: 0, plans: null };
async function loadPlans() {
  if (plansCache.plans && Date.now() - plansCache.at < 60000) return plansCache.plans;
  const snap = await adminDb.collection("adminConfig").doc("plans").get();
  const plans = mergePlans(snap.exists ? snap.data().plans || {} : {});
  plansCache = { at: Date.now(), plans };
  return plans;
}

function parseBody(body) {
  if (typeof body !== "string") return body || {};
  try {
    return JSON.parse(body);
  } catch {
    return {};
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "no-store");

  const token = readBearerToken(req.headers.authorization);
  if (!token) return res.status(401).json({ error: "auth_required" });
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (e) {
    console.error("Usage: ID token rejected:", e.code || e.message);
    return res.status(401).json({ error: "auth_required" });
  }
  const who = { uid: decoded.uid, guest: isAnonymousToken(decoded) };

  try {
    const plans = await loadPlans();
    if (req.method === "GET") return res.status(200).json(await summary(adminDb, { ...who, plans }));

    const body = parseBody(req.body);
    if (body.action === "log") {
      if (!usageKeyValid(req.headers[USAGE_KEY_HEADER.toLowerCase()])) return res.status(403).json({ error: "forbidden" });
      if (!Object.hasOwn(PRICES, body.model) || !Object.hasOwn(ROUTES, body.route)) return res.status(400).json({ error: "unknown_model" });
      const clamp = (v, max) => Math.min(Math.max(Math.floor(Number(v) || 0), 0), max);
      const t = body.tokens || {};
      const tokens = { in: clamp(t.in, 2_000_000), out: clamp(t.out, 200_000), cacheRead: clamp(t.cacheRead, 2_000_000), cacheWrite: clamp(t.cacheWrite, 2_000_000), audioIn: clamp(t.audioIn, 200_000) };
      const plan = who.guest ? "guest" : String(body.plan || "free").slice(0, 20);
      const r = await recordCost(adminDb, (n) => FieldValue.increment(n), { uid: who.uid, plan, route: body.route, model: body.model, tokens });
      await recordActivity(adminDb, who.uid, { what: body.route, inr: r.inr });
      return res.status(200).json(r);
    }
    if (body.action === "check") {
      if (!isMetered(body.feature)) return res.status(400).json({ error: "unknown_feature" });
      const d = await checkAndReserve(adminDb, { ...who, feature: body.feature, plans });
      if (!d.allowed && d.body?.code === "LIMIT_REACHED") await recordLimitHit(adminDb, (n) => FieldValue.increment(n), who.uid, d.body.feature);
      else if (!d.allowed && d.body?.error === GUEST_LIMIT_CODE) await recordLimitHit(adminDb, (n) => FieldValue.increment(n), who.uid, "guestQuestions");
      // uid: so edge functions behind gate() can file what they make under the student
      // (study diagrams in R2) without verifying the ID token a second time.
      return res.status(d.allowed ? 200 : d.status).json(d.allowed ? { ...d.body, uid: who.uid } : d.body);
    }
    if (body.action === "commit") {
      if (body.charge != null && !FEATURE_IDS.includes(body.charge)) return res.status(400).json({ error: "unknown_feature" });
      return res.status(200).json(await commit(adminDb, { ...who, charge: body.charge || null }));
    }
    return res.status(400).json({ error: "unknown_action" });
  } catch (e) {
    console.error("Usage: failed:", e.message);
    return res.status(503).json({ error: "usage_unavailable" });
  }
}
