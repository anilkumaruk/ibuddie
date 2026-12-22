import { createHmac, timingSafeEqual } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb, adminAuth } from "./firebaseadmin.js";
import { SUBSCRIPTION_KEYS, LEGACY_PLAN_OF, mergePlans, planById, activePlanId } from "./plans.js";
import {
  SITE, DEFAULT_FROM, EMAIL_AUDIENCES, sendBatch, welcomeEmail, weeklyEmail, announcementEmail, receiptEmail,
  planEndingEmail, cleanSubject, cleanBody, weekStartIST, weekLabelIST, dayKeyIST, willRenew,
  logEntry, LOG_KEEP_DAYS,
} from "./email.js";

// Server-side email jobs. Preferences and bookkeeping live in the server-only collection
// emailPrefs/{uid}: { announcements, weekly (both default on), welcomedAt, lastWeeklyAt,
// lastTotals, receipts: { [subscriptionId]: { paid, until } }, reminders: { [key]: at } }.
//
// Resend's free plan allows 100 emails a day, so every send reserves from a per-day counter
// (emailDaily/{YYYY-MM-DD}). Whatever doesn't fit waits for the next daily run: big
// announcements keep a pending list, and weekly summaries carry on later in the week.

const prefsCol = () => adminDb.collection("emailPrefs");
const env = () => ({
  apiKey: process.env.RESEND_API_KEY || "",
  from: process.env.EMAIL_FROM || DEFAULT_FROM,
  limit: Number(process.env.EMAIL_DAILY_LIMIT) || 100,
  secret: process.env.EMAIL_UNSUB_SECRET || "",
});
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY);
const unsubConfigured = () => Boolean(process.env.EMAIL_UNSUB_SECRET);
const DAY = 86400000;
const httpError = (status, message) => Object.assign(new Error(message), { status });

// ── Unsubscribe links ────────────────────────────────────────────────────────────────────────
const unsubToken = (uid, secret) => createHmac("sha256", secret).update(`unsub:${uid}`).digest("hex").slice(0, 32);

export function unsubscribeUrl(uid) {
  const { secret } = env();
  return secret ? `${SITE}/api/email?action=unsubscribe&u=${encodeURIComponent(uid)}&t=${unsubToken(uid, secret)}` : "";
}

export function checkUnsubscribe(uid, token) {
  const { secret } = env();
  if (!secret || !uid) return false;
  const a = Buffer.from(String(token || ""));
  const b = Buffer.from(unsubToken(String(uid), secret));
  return a.length === b.length && timingSafeEqual(a, b);
}

const unsubHeaders = (url) => (url ? { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : undefined);

export async function unsubscribe(uid) {
  await prefsCol().doc(uid).set({ announcements: false, weekly: false, unsubscribedAt: Date.now() }, { merge: true });
}

// ── Preferences (Settings) ───────────────────────────────────────────────────────────────────
export async function getPrefs(uid) {
  const snap = await prefsCol().doc(uid).get();
  const p = snap.exists ? snap.data() : {};
  return { announcements: p.announcements !== false, weekly: p.weekly !== false, configured: emailConfigured() };
}

export async function savePrefs(uid, input) {
  await prefsCol().doc(uid).set({ announcements: Boolean(input.announcements), weekly: Boolean(input.weekly), updatedAt: Date.now() }, { merge: true });
  return getPrefs(uid);
}

export async function deletePrefs(uid) {
  await prefsCol().doc(uid).delete().catch(() => {});
}

// ── Daily allowance + sending ────────────────────────────────────────────────────────────────
const dailyRef = (now = Date.now()) => adminDb.collection("emailDaily").doc(dayKeyIST(now));

async function usedToday() {
  const snap = await dailyRef().get();
  return snap.exists ? snap.data().sent || 0 : 0;
}

export async function remainingToday() {
  return Math.max(0, env().limit - (await usedToday()));
}

async function reserve(n) {
  const ref = dailyRef();
  const { limit } = env();
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = snap.exists ? snap.data().sent || 0 : 0;
    const take = Math.max(0, Math.min(n, limit - used));
    if (take) tx.set(ref, { sent: used + take, at: Date.now() }, { merge: true });
    return take;
  });
}

// Send what fits in today's allowance. messages: [{ to, subject, html, text, headers?, kind,
// uid?, ref? }]. Every message that was sent (or failed) is written to the emailLog.
async function deliver(messages) {
  if (!messages.length) return { sent: 0, failed: 0, skipped: 0, firstError: null };
  const take = await reserve(messages.length);
  const { apiKey, from } = env();
  const r = take ? await sendBatch(messages.slice(0, take), { apiKey, from }) : { sent: 0, failed: 0, firstError: null, results: [] };
  if (r.failed) await dailyRef().set({ sent: FieldValue.increment(-r.failed) }, { merge: true }).catch(() => {});
  await writeLog(messages.slice(0, take), r.results || []);
  const { results: _results, ...rest } = r;
  return { ...rest, skipped: messages.length - take };
}

// ── Sent-email log ───────────────────────────────────────────────────────────────────────────
// emailLog/{auto}: one doc per email (server-only). Kept LOG_KEEP_DAYS days.
const logCol = () => adminDb.collection("emailLog");

async function writeLog(messages, results) {
  const now = Date.now();
  try {
    for (let i = 0; i < messages.length; i += 400) {
      const batch = adminDb.batch();
      messages.slice(i, i + 400).forEach((m, j) => batch.set(logCol().doc(), logEntry(m, results[i + j], now)));
      await batch.commit();
    }
  } catch (e) {
    console.error("emailLog write failed:", e.message);
  }
}

async function pruneLog(now = Date.now()) {
  const old = await logCol().where("at", "<", now - LOG_KEEP_DAYS * DAY).limit(400).get();
  if (old.empty) return 0;
  const batch = adminDb.batch();
  old.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  return old.size;
}

const LOG_PAGE = 50;
// Admin list: newest first, 50 at a time (before = the last `at` shown), or every email to one
// address (newest 200).
export async function emailLog({ email, before } = {}) {
  const q = String(email || "").trim().toLowerCase();
  let snap;
  if (q) {
    snap = await logCol().where("toLower", "==", q).limit(200).get();
  } else {
    let query = logCol().orderBy("at", "desc");
    if (Number(before) > 0) query = query.where("at", "<", Number(before));
    snap = await query.limit(LOG_PAGE).get();
  }
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
  return { items, more: !q && items.length === LOG_PAGE };
}

const logRun = (run) => adminDb.collection("emailRuns").add({ at: Date.now(), ...run }).catch((e) => console.error("emailRuns log failed:", e.message));

// ── Lookups ──────────────────────────────────────────────────────────────────────────────────
let plansCache = { at: 0, plans: null };
async function loadPlans() {
  if (plansCache.plans && Date.now() - plansCache.at < 60000) return plansCache.plans;
  const snap = await adminDb.collection("adminConfig").doc("plans").get();
  plansCache = { at: Date.now(), plans: mergePlans(snap.exists ? snap.data().plans || {} : {}) };
  return plansCache.plans;
}
const planNameOf = (plans, key) => planById(plans, LEGACY_PLAN_OF[key] || key)?.name || "paid";

// Signed-in students with an email (Google / email sign-in; phone-only and guest accounts have none).
async function studentsWithEmail({ activeWithinDays = 0 } = {}) {
  const out = [];
  const since = Date.now() - activeWithinDays * DAY;
  let pageToken;
  do {
    const page = await adminAuth.listUsers(1000, pageToken);
    for (const u of page.users) {
      if (!u.email || u.disabled || !u.providerData?.length) continue;
      if (activeWithinDays) {
        const last = Date.parse(u.metadata.lastRefreshTime || u.metadata.lastSignInTime || "") || 0;
        if (last < since) continue;
      }
      out.push({ uid: u.uid, email: u.email, name: u.displayName || "" });
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return out;
}

async function allPrefs() {
  const snap = await prefsCol().get();
  return new Map(snap.docs.map((d) => [d.id, d.data()]));
}

// uids with a live paid plan (own subscription or college plan).
async function paidUids(now = Date.now()) {
  const keys = [...SUBSCRIPTION_KEYS, "college"];
  const snaps = await Promise.all(keys.map((k) => adminDb.collection("users").where(`subscriptions.${k}.active`, "==", true).get()));
  const ids = new Set();
  for (const s of snaps) for (const d of s.docs) if (activePlanId(d.data().subscriptions || {}, now) !== "free") ids.add(d.id);
  return ids;
}

// ── Receipts (checked with Razorpay, so a forged Firestore entry can't trigger one) ─────────
let razorpayClient = null;
async function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return null;
  if (!razorpayClient) {
    const { default: Razorpay } = await import("razorpay");
    razorpayClient = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  }
  return razorpayClient;
}

// Receipt emails owed to one student: one per paid billing cycle (Razorpay's paid_count).
async function receiptsFor({ uid, email, name }, subscriptions, prefs, plans) {
  const messages = [];
  const patch = {};
  for (const key of SUBSCRIPTION_KEYS) {
    const e = subscriptions?.[key];
    if (!e?.active || !e.subscriptionId) continue;
    const seen = prefs.receipts?.[e.subscriptionId];
    // Nothing new since the last receipt: the paid-through date hasn't moved.
    if (seen && (e.expiresAt || 0) <= (seen.until || 0) + DAY) continue;
    let sub;
    try {
      const rp = await razorpay();
      if (!rp) continue;
      sub = await rp.subscriptions.fetch(e.subscriptionId);
    } catch (err) {
      console.error(`Receipt check for ${uid} failed:`, err?.error?.description || err.message);
      continue;
    }
    if (sub?.notes?.uid !== uid) continue;
    const paid = Number(sub.paid_count) || 0;
    const until = (Number(sub.current_end) || 0) * 1000;
    patch[`receipts.${e.subscriptionId}`] = { paid, until };
    if (paid > (seen?.paid || 0) && until > Date.now()) {
      const m = receiptEmail({ name, planName: planNameOf(plans, key), until, renews: willRenew(sub.status) });
      messages.push({ to: email, ...m, kind: "receipt", uid });
    }
  }
  return { messages, patch };
}

// Called by the app after sign-in and when the plan changes: the one-time welcome email and any
// receipt that's due. Idempotent; cheap when there's nothing to send.
export async function syncUser(decoded) {
  if (!emailConfigured() || !decoded?.email) return { sent: 0 };
  const uid = decoded.uid;
  const ref = prefsCol().doc(uid);
  const prefs = (await ref.get()).data() || {};
  const name = decoded.name || "";
  const messages = [];
  const patch = {};

  if (!prefs.welcomedAt) {
    const user = await adminAuth.getUser(uid);
    const isNew = Date.now() - (Date.parse(user.metadata.creationTime) || 0) < 3 * DAY;
    const trusted = decoded.email_verified || decoded.firebase?.sign_in_provider === "google.com";
    if (isNew && trusted) messages.push({ to: decoded.email, ...welcomeEmail({ name }), kind: "welcome", uid });
    patch.welcomedAt = isNew && trusted ? Date.now() : -1; // -1: account predates welcome emails
  }

  const userSnap = await adminDb.collection("users").doc(uid).get();
  const subs = userSnap.exists ? userSnap.data().subscriptions || {} : {};
  const r = await receiptsFor({ uid, email: decoded.email, name }, subs, prefs, await loadPlans());
  messages.push(...r.messages);
  Object.assign(patch, r.patch);

  const result = await deliver(messages);
  // If anything didn't go out (daily limit or an error), leave it all due so the next sign-in
  // or the daily job retries. The "-1 = no welcome needed" mark is safe to keep.
  if (result.sent < messages.length) {
    for (const k of Object.keys(patch)) if (k.startsWith("receipts.") || (k === "welcomedAt" && patch.welcomedAt > 0)) delete patch[k];
  }
  if (Object.keys(patch).length) {
    // Dotted receipt keys need update(); make sure the doc exists first.
    await ref.set({ uid }, { merge: true });
    await ref.update(patch);
  }
  return { sent: result.sent };
}

// ── Daily job (Vercel Cron) ──────────────────────────────────────────────────────────────────
async function planReminders(now, plans) {
  const prefsMap = await allPrefs();
  const out = [];
  for (const key of SUBSCRIPTION_KEYS) {
    const snap = await adminDb.collection("users").where(`subscriptions.${key}.active`, "==", true).get();
    for (const d of snap.docs) {
      const e = d.data().subscriptions?.[key];
      if (!e?.expiresAt || e.expiresAt < now || e.expiresAt > now + 3 * DAY || willRenew(e.status)) continue;
      const rkey = `${key}:${e.expiresAt}`;
      if (prefsMap.get(d.id)?.reminders?.[rkey]) continue;
      out.push({ uid: d.id, key, rkey, until: e.expiresAt });
    }
  }
  const messages = [];
  const marks = [];
  for (const r of out) {
    try {
      const u = await adminAuth.getUser(r.uid);
      if (!u.email) continue;
      messages.push({ to: u.email, ...planEndingEmail({ name: u.displayName, planName: planNameOf(plans, r.key), until: r.until }), kind: "reminder", uid: r.uid });
      marks.push(r);
    } catch {
      // Deleted account — skip.
    }
  }
  const res = await deliver(messages);
  await Promise.all(marks.slice(0, res.sent).map((r) => prefsCol().doc(r.uid).set({ reminders: { [r.rkey]: now } }, { merge: true })));
  return res;
}

async function receiptCatchUp(plans) {
  const prefsMap = await allPrefs();
  const keys = SUBSCRIPTION_KEYS;
  const snaps = await Promise.all(keys.map((k) => adminDb.collection("users").where(`subscriptions.${k}.active`, "==", true).get()));
  const docs = new Map();
  for (const s of snaps) for (const d of s.docs) docs.set(d.id, d.data());
  let sent = 0;
  for (const [uid, data] of docs) {
    let u;
    try {
      u = await adminAuth.getUser(uid);
    } catch {
      continue;
    }
    if (!u.email) continue;
    const prefs = prefsMap.get(uid) || {};
    const r = await receiptsFor({ uid, email: u.email, name: u.displayName }, data.subscriptions, prefs, plans);
    if (!r.messages.length && !Object.keys(r.patch).length) continue;
    const res = await deliver(r.messages);
    sent += res.sent;
    if (res.sent < r.messages.length) {
      if (res.skipped) break; // out of allowance — try again tomorrow, without marking
      continue; // send error — leave it due
    }
    await prefsCol().doc(uid).set({ uid }, { merge: true });
    await prefsCol().doc(uid).update(r.patch);
  }
  return { sent };
}

async function weeklySummaries(now) {
  const start = weekStartIST(now);
  const room = await remainingToday();
  if (!room || !unsubConfigured()) return { due: 0, sent: 0, skipped: 0 };
  const prefsMap = await allPrefs();
  const due = (await studentsWithEmail({ activeWithinDays: 14 })).filter((s) => {
    const p = prefsMap.get(s.uid) || {};
    return p.weekly !== false && (p.lastWeeklyAt || 0) < start;
  });
  const batch = due.slice(0, room);
  const week = weekLabelIST(now);
  const messages = [];
  const updates = [];
  for (const s of batch) {
    const userSnap = await adminDb.collection("users").doc(s.uid).get();
    const user = userSnap.exists ? userSnap.data() : {};
    const total = user.totalDoubtsAsked || 0;
    const base = prefsMap.get(s.uid)?.lastTotals?.doubts;
    const tests = await adminDb.collection("users").doc(s.uid).collection("mockTestResults").where("ts", ">=", start - 7 * DAY).where("ts", "<", start).get();
    const pcts = tests.docs.map((d) => d.data()).filter((t) => t.total > 0).map((t) => (100 * (t.score || 0)) / t.total);
    const url = unsubscribeUrl(s.uid);
    const m = weeklyEmail({
      name: s.name || user.profile?.name, week, doubts: base == null ? null : Math.max(0, total - base), totalDoubts: total,
      tests: tests.size, avgPct: pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : NaN, streak: user.streak?.current || 0, unsubscribeUrl: url,
    });
    messages.push({ to: s.email, ...m, headers: unsubHeaders(url), kind: "weekly", uid: s.uid });
    updates.push({ uid: s.uid, total });
  }
  const res = await deliver(messages);
  // Batch sends are all-or-nothing per 100, so mark everyone up to the number sent.
  await Promise.all(updates.slice(0, res.sent).map((u) => prefsCol().doc(u.uid).set({ lastWeeklyAt: now, lastTotals: { doubts: u.total } }, { merge: true })));
  return { due: due.length, ...res };
}

export async function dailyJob(now = Date.now()) {
  if (!emailConfigured()) return { skipped: "RESEND_API_KEY is not set" };
  const plans = await loadPlans();
  const out = {};
  // Account emails first, then announcements, then summaries — the allowance runs out last on those.
  out.receipts = await receiptCatchUp(plans).catch((e) => ({ error: e.message }));
  out.reminders = await planReminders(now, plans).catch((e) => ({ error: e.message }));
  out.campaigns = await continueCampaigns().catch((e) => ({ error: e.message }));
  out.weekly = await weeklySummaries(now).catch((e) => ({ error: e.message }));
  out.logPruned = await pruneLog(now).catch((e) => ({ error: e.message }));
  await logRun({ kind: "daily", ...JSON.parse(JSON.stringify(out)) });
  return out;
}

// ── Announcements (Admin) ────────────────────────────────────────────────────────────────────
const campaigns = () => adminDb.collection("emailCampaigns");

async function processCampaign(ref) {
  const snap = await ref.get();
  const c = snap.data();
  if (!c || c.status !== "sending") return { sent: 0 };
  const room = await remainingToday();
  const batch = (c.pending || []).slice(0, room);
  const messages = batch.map((r) => {
    const url = unsubscribeUrl(r.uid);
    return { to: r.email, ...announcementEmail({ subject: c.subject, text: c.text, unsubscribeUrl: url }), headers: unsubHeaders(url), kind: "announcement", uid: r.uid, ref: ref.id };
  });
  const res = await deliver(messages);
  // Rate/quota errors are retried on the next run; other failures (bad address) are dropped.
  const retry = res.failed && /quota|rate|limit|429/i.test(res.firstError || "");
  const done = res.sent + (retry ? 0 : res.failed);
  const pending = (c.pending || []).slice(done);
  await ref.update({
    pending, sent: (c.sent || 0) + res.sent, failed: (c.failed || 0) + (retry ? 0 : res.failed),
    firstError: c.firstError || res.firstError || null, status: pending.length ? "sending" : "done", updatedAt: Date.now(),
  });
  return { sent: res.sent, failed: res.failed, left: pending.length };
}

async function continueCampaigns() {
  const snap = await campaigns().where("status", "==", "sending").get();
  let sent = 0;
  for (const d of snap.docs.sort((a, b) => (a.data().at || 0) - (b.data().at || 0))) {
    sent += (await processCampaign(d.ref)).sent;
    if (!(await remainingToday())) break;
  }
  return { sent };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function startCampaign({ subject, text, audience, testEmail, by }) {
  const s = cleanSubject(subject);
  const t = cleanBody(text);
  if (!emailConfigured()) throw httpError(400, "Email isn't connected yet (RESEND_API_KEY is missing on Vercel).");
  if (!unsubConfigured()) throw httpError(400, "Add EMAIL_UNSUB_SECRET on Vercel first — announcements need an unsubscribe link.");
  if (testEmail) {
    if (!EMAIL_RE.test(String(testEmail).trim())) throw httpError(400, "Enter a valid email for the test.");
    const url = unsubscribeUrl("test");
    const r = await deliver([{ to: String(testEmail).trim(), ...announcementEmail({ subject: `[Test] ${s}`, text: t, unsubscribeUrl: url }), kind: "test" }]);
    if (!r.sent) throw httpError(502, r.skipped ? "Today's email limit is used up. Try again tomorrow." : `Couldn't send: ${r.firstError}`);
    return { test: true, sent: 1 };
  }
  if (!EMAIL_AUDIENCES[audience]) throw httpError(400, "Choose who gets it.");
  const [students, prefsMap] = await Promise.all([studentsWithEmail(), allPrefs()]);
  const paid = audience === "all" ? null : await paidUids();
  const pending = students
    .filter((st) => prefsMap.get(st.uid)?.announcements !== false)
    .filter((st) => !paid || (audience === "paid" ? paid.has(st.uid) : !paid.has(st.uid)))
    .map(({ uid, email }) => ({ uid, email }));
  if (!pending.length) throw httpError(400, "Nobody to send to in that group.");
  const ref = await campaigns().add({ subject: s, text: t, audience, by: by || null, at: Date.now(), status: "sending", total: pending.length, pending, sent: 0, failed: 0 });
  const r = await processCampaign(ref);
  return { id: ref.id, total: pending.length, ...r };
}

export async function emailOverview() {
  const [used, camps, runs] = await Promise.all([
    usedToday(),
    campaigns().orderBy("at", "desc").limit(10).get(),
    adminDb.collection("emailRuns").orderBy("at", "desc").limit(7).get(),
  ]);
  return {
    configured: emailConfigured(),
    unsubscribe: unsubConfigured(),
    from: env().from,
    limit: env().limit,
    usedToday: used,
    campaigns: camps.docs.map((d) => {
      const { pending, ...c } = d.data();
      return { id: d.id, ...c, left: (pending || []).length };
    }),
    runs: runs.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
}
