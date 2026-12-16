import { adminDb } from "./firebaseadmin.js";
import {
  TEMPLATES, AUDIENCES, WHATSAPP_PHONE_ID_DEFAULT, normalizeIndianPhone, displayPhone, firstName,
  cleanAnnouncement, weeklyParams, sendTemplate, maskPhone, explainError, statusMovesForward, isStopWord, parseWebhook,
} from "./whatsapp.js";

// Server-side WhatsApp jobs (Firestore + the Cloud API). Numbers live in the server-only
// collection whatsappContacts/{uid} — never on users/{uid}, which the browser can write — and
// only the student can add or remove them (api/_routes/whatsapp.js), with consent ticked.

const contacts = () => adminDb.collection("whatsappContacts");
const env = () => ({ token: process.env.WHATSAPP_TOKEN || "", phoneId: process.env.WHATSAPP_PHONE_ID || WHATSAPP_PHONE_ID_DEFAULT });
export const whatsappConfigured = () => Boolean(process.env.WHATSAPP_TOKEN);
export const webhookConfigured = () => Boolean(process.env.WHATSAPP_WEBHOOK_SECRET);

// Every message Meta accepts is logged in whatsappMessages/{wamid} (server-only), so the webhook
// can fill in delivered / read / failed and the reason. Only the last 4 digits are kept.
const messages = () => adminDb.collection("whatsappMessages");

async function send(to, template, params, kind = template) {
  const r = await sendTemplate({ to, template, params, ...env() });
  if (r.ok && r.id) {
    await messages().doc(r.id).set({ to: maskPhone(to), template, kind, at: Date.now(), status: "accepted" }, { merge: true })
      .catch((e) => console.error("WhatsApp message log failed:", e.message));
  }
  return r;
}

// What the student sees in Settings.
export function publicContact(c = {}) {
  return {
    studentPhone: displayPhone(c.studentPhone), studentOptIn: Boolean(c.studentOptIn),
    parentPhone: displayPhone(c.parentPhone), parentOptIn: Boolean(c.parentOptIn),
    configured: whatsappConfigured(),
  };
}

export async function getContact(uid) {
  const snap = await contacts().doc(uid).get();
  return snap.exists ? snap.data() : {};
}

// Save the student's numbers. A number that's newly switched on gets a welcome message once.
export async function saveContact(uid, name, input) {
  const studentOptIn = Boolean(input.studentOptIn);
  const parentOptIn = Boolean(input.parentOptIn);
  const studentPhone = input.studentPhone ? normalizeIndianPhone(input.studentPhone) : null;
  const parentPhone = input.parentPhone ? normalizeIndianPhone(input.parentPhone) : null;
  if (input.studentPhone && !studentPhone) throw Object.assign(new Error("Enter your 10-digit mobile number."), { status: 400 });
  if (input.parentPhone && !parentPhone) throw Object.assign(new Error("Enter your parent's 10-digit mobile number."), { status: 400 });
  if (studentOptIn && !studentPhone) throw Object.assign(new Error("Add your WhatsApp number first."), { status: 400 });
  if (parentOptIn && !parentPhone) throw Object.assign(new Error("Add your parent's WhatsApp number first."), { status: 400 });

  const ref = contacts().doc(uid);
  const prev = await getContact(uid);
  const now = Date.now();
  const next = {
    uid, name: firstName(name), studentPhone, studentOptIn, parentPhone, parentOptIn, updatedAt: now,
    welcomed: { ...(prev.welcomed || {}) },
  };
  // The weekly report counts doubts since the last report, so start from today's total.
  if (parentOptIn && !prev.parentOptIn) {
    const user = await adminDb.collection("users").doc(uid).get();
    next.lastTotals = { doubts: user.exists ? user.data().totalDoubtsAsked || 0 : 0 };
  }

  const welcomes = [];
  if (studentOptIn && studentPhone && !next.welcomed[studentPhone]) welcomes.push([studentPhone, TEMPLATES.welcome, [next.name]]);
  if (parentOptIn && parentPhone && !next.welcomed[parentPhone]) welcomes.push([parentPhone, TEMPLATES.parentWelcome, [next.name]]);
  for (const [to, template, params] of welcomes) {
    const r = await send(to, template, params);
    if (r.ok) next.welcomed[to] = now;
    else console.error(`WhatsApp welcome to …${to.slice(-4)} failed:`, r.error);
  }
  await ref.set(next, { merge: true });
  return next;
}

export async function deleteContact(uid) {
  await contacts().doc(uid).delete().catch(() => {});
}

// Run `fn` over `items` a few at a time (the Cloud API allows ~80 messages/second; we stay low).
async function pool(items, fn, size = 5) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

// Sunday report to every parent who was added with consent. Skips anyone reported in the
// last 5 days, so a re-run (or a manual run from Admin) never sends twice in one week.
export async function sendWeeklyReports({ now = Date.now(), onlyUid = null } = {}) {
  let q = contacts().where("parentOptIn", "==", true);
  const snap = await q.get();
  const due = snap.docs.map((d) => d.data()).filter((c) => c.parentPhone && (onlyUid ? c.uid === onlyUid : !(c.lastReportAt && now - c.lastReportAt < 5 * 86400000)));
  const weekAgo = now - 7 * 86400000;
  const results = await pool(due, async (c) => {
    try {
      const userSnap = await adminDb.collection("users").doc(c.uid).get();
      const user = userSnap.exists ? userSnap.data() : {};
      const total = user.totalDoubtsAsked || 0;
      const doubts = Math.max(0, total - (c.lastTotals?.doubts ?? total));
      const tests = await adminDb.collection("users").doc(c.uid).collection("mockTestResults").where("ts", ">=", weekAgo).get();
      const pcts = tests.docs.map((d) => d.data()).filter((t) => t.total > 0).map((t) => (100 * (t.score || 0)) / t.total);
      const avgPct = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : NaN;
      const params = weeklyParams({ name: c.name, doubts, tests: tests.size, avgPct, streak: user.streak?.current || 0 }, now);
      const r = await send(c.parentPhone, TEMPLATES.weekly, params);
      if (r.ok) await contacts().doc(c.uid).set({ lastReportAt: now, lastTotals: { doubts: total } }, { merge: true });
      else console.error(`Weekly report for ${c.uid} failed:`, r.error);
      return r.ok;
    } catch (e) {
      console.error(`Weekly report for ${c.uid} failed:`, e.message);
      return false;
    }
  });
  const sent = results.filter(Boolean).length;
  await adminDb.collection("whatsappRuns").add({ kind: "weekly", at: now, due: due.length, sent, failed: due.length - sent });
  return { due: due.length, sent, failed: due.length - sent };
}

// Who an announcement would go to: opted-in numbers, each number once.
async function recipients(audience) {
  const wantStudents = audience === "students" || audience === "both";
  const wantParents = audience === "parents" || audience === "both";
  const snap = await contacts().get();
  const set = new Set();
  for (const d of snap.docs) {
    const c = d.data();
    if (wantStudents && c.studentOptIn && c.studentPhone) set.add(c.studentPhone);
    if (wantParents && c.parentOptIn && c.parentPhone) set.add(c.parentPhone);
  }
  return [...set];
}

export async function whatsappOverview() {
  const snap = await contacts().get();
  const all = snap.docs.map((d) => d.data());
  const runs = await adminDb.collection("whatsappRuns").orderBy("at", "desc").limit(20).get();
  const recent = await messages().orderBy("at", "desc").limit(30).get();
  return {
    configured: whatsappConfigured(),
    webhook: webhookConfigured(),
    messages: recent.docs.map((d) => {
      const m = d.data();
      return { id: d.id, to: m.to, template: m.template, kind: m.kind, at: m.at, status: m.status, statusAt: m.statusAt || null, reason: m.error ? explainError(m.error) : "", code: m.error?.code || null };
    }),
    students: all.filter((c) => c.studentOptIn && c.studentPhone).length,
    parents: all.filter((c) => c.parentOptIn && c.parentPhone).length,
    runs: runs.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
}

// Admin announcement. `testPhone` sends to that one number only, to check the wording first.
export async function broadcast({ text, audience, testPhone, by }) {
  const message = cleanAnnouncement(text);
  if (testPhone) {
    const to = normalizeIndianPhone(testPhone);
    if (!to) throw Object.assign(new Error("Enter a 10-digit mobile number for the test."), { status: 400 });
    const r = await send(to, TEMPLATES.announcement, [message], "test");
    if (!r.ok) throw Object.assign(new Error(`WhatsApp refused it: ${r.error}`), { status: 502 });
    return { sent: 1, failed: 0, test: true, id: r.id };
  }
  if (!AUDIENCES.includes(audience)) throw Object.assign(new Error("Choose who gets it."), { status: 400 });
  if (!whatsappConfigured()) throw Object.assign(new Error("WhatsApp isn't connected yet (WHATSAPP_TOKEN is missing on Vercel)."), { status: 400 });
  const list = await recipients(audience);
  const results = await pool(list, (to) => send(to, TEMPLATES.announcement, [message]));
  const sent = results.filter((r) => r.ok).length;
  const firstError = results.find((r) => !r.ok)?.error || null;
  await adminDb.collection("whatsappRuns").add({ kind: "announcement", at: Date.now(), audience, text: message, due: list.length, sent, failed: list.length - sent, firstError, by: by || null });
  return { sent, failed: list.length - sent, firstError };
}

// Meta's webhook: delivery statuses for messages we sent, and replies. A reply of STOP turns
// WhatsApp off for that number (student updates and/or the parent report).
export async function applyWebhook(body) {
  const { statuses, inbound } = parseWebhook(body);
  for (const st of statuses) {
    const ref = messages().doc(st.id);
    const snap = await ref.get();
    const prev = snap.exists ? snap.data().status : null;
    if (prev && !statusMovesForward(prev, st.status)) continue;
    const patch = { status: st.status, statusAt: st.at, ...(st.error ? { error: st.error } : {}) };
    if (!snap.exists) Object.assign(patch, { at: st.at, kind: "unknown", template: "" });
    await ref.set(patch, { merge: true });
    if (st.error) console.error(`WhatsApp ${st.id} failed: ${st.error.code} ${st.error.title}`);
  }
  let stopped = 0;
  for (const m of inbound) {
    if (!isStopWord(m.text)) continue;
    const [asStudent, asParent] = await Promise.all([
      contacts().where("studentPhone", "==", m.from).get(),
      contacts().where("parentPhone", "==", m.from).get(),
    ]);
    const now = Date.now();
    await Promise.all([
      ...asStudent.docs.map((d) => d.ref.set({ studentOptIn: false, stoppedAt: now }, { merge: true })),
      ...asParent.docs.map((d) => d.ref.set({ parentOptIn: false, stoppedAt: now }, { merge: true })),
    ]);
    if (asStudent.size || asParent.size) {
      stopped++;
      await adminDb.collection("whatsappRuns").add({ kind: "stop", at: now, to: maskPhone(m.from), due: 0, sent: 0, failed: 0 });
    }
  }
  return { statuses: statuses.length, stopped };
}
