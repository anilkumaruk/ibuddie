// What each student did recently, for the admin Users page. Server-only, like aiUsage.
//
// activity/{uid} = { events: [{ at, what, n, inr? }] newest last, capped at ACTIVITY_CAP }
//   what: a feature key (ROUTE_LABELS / "bankPractice"); n: how many times in a row (repeats
//   within MERGE_MS fold into one line, e.g. a photo check + its doubt answer).
// Written by /api/usage "log" (every AI call) and /api/bank (bank practice), and on every
// refused-at-the-limit request ("limit_<feature>"). Never throws.
//
// limitHits/{uid} = { count, lastAt, features: { fastDoubt: n, … } } — the Follow up page's
//   "Limits hit" list (students who want more than their plan gives).

import { LIMIT_FEATURES } from "./plans.js";

export const ACTIVITY_CAP = 30;
export const MERGE_MS = 2 * 60 * 1000;


export const LIMIT_LABELS = {
  ...Object.fromEntries(Object.entries(LIMIT_FEATURES).map(([k, f]) => [k, f.many])),
  bankPractice: "daily bank questions",
  guestQuestions: "free guest questions",
};
export const LIMIT_PREFIX = "limit_";

export function activityLabel(what) {
  if (String(what).startsWith(LIMIT_PREFIX)) {
    const f = what.slice(LIMIT_PREFIX.length);
    return `Hit the limit: ${LIMIT_LABELS[f] || f}`;
  }
  return ACTIVITY_LABELS[what] || what;
}

// lib/ai/models.js ROUTES → what the team reads (the student's action, not the model).
export const ACTIVITY_LABELS = {
  fastDoubt: "Asked a doubt",
  deepDoubt: "Asked a doubt (deep answer)",
  kanglish: "Asked a doubt (Kanglish)",
  fallback: "Asked a doubt",
  fallbackDeep: "Asked a doubt (deep answer)",
  imageCheck: "Sent a photo",
  mockTest: "Took an AI mock test",
  studyPlan: "Made a study plan",
  studyImage: "Made a diagram",
  studySvg: "Made a diagram",
  vivaGrade: "Viva practice",
  vivaListen: "Viva practice (voice)",
  assistant: "Used the assistant",
  pyq: "PYQ practice",
  importantTopics: "Important topics",
  speak: "Listened to an answer",
  bankPractice: "Practised bank questions",
};

// Doubt routes that are one action for the student, so they merge with each other.
const SAME = { fallback: "fastDoubt", fallbackDeep: "deepDoubt", studySvg: "studyImage" };
const kind = (what) => SAME[what] || what;

const round2 = (x) => Math.round(x * 100) / 100;

// Pure: the list after one more event.
export function addEvent(list, { at, what, n = 1, inr = 0 }, cap = ACTIVITY_CAP) {
  const out = Array.isArray(list) ? [...list] : [];
  const last = out.at(-1);
  if (last && kind(last.what) === kind(what) && at - last.at <= MERGE_MS) {
    out[out.length - 1] = { ...last, at, n: (last.n || 1) + n, ...(inr || last.inr ? { inr: round2((last.inr || 0) + inr) } : {}) };
  } else {
    out.push({ at, what: kind(what), n, ...(inr ? { inr: round2(inr) } : {}) });
  }
  return out.slice(-cap);
}

export async function recordActivity(db, uid, ev) {
  if (!uid || !ev?.what) return;
  try {
    const ref = db.collection("activity").doc(uid);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const events = addEvent(snap.exists ? snap.data().events : [], { at: Date.now(), ...ev });
      tx.set(ref, { events, updatedAt: Date.now() });
    });
  } catch (e) {
    console.error("activity: failed:", e.message);
  }
}

// A refused-at-the-limit request: the student's timeline plus the limitHits list.
// inc is FieldValue.increment.
export async function recordLimitHit(db, inc, uid, feature) {
  if (!uid || !feature) return;
  const f = String(feature).replace(/[^A-Za-z]/g, "").slice(0, 30);
  try {
    await db.collection("limitHits").doc(uid).set({ count: inc(1), lastAt: Date.now(), features: { [f]: inc(1) } }, { merge: true });
  } catch (e) {
    console.error("limitHits: failed:", e.message);
  }
  await recordActivity(db, uid, { what: `${LIMIT_PREFIX}${f}` });
}

// Weak spots from saved mock-test results (users/{uid}/mockTestResults):
//   chapters: chapter tests by average score, lowest first (only below 70%)
//   topics: the topics they got wrong most often
//   recent: the last 5 scores
export function weakAreas(results, { chapters = 3, topics = 5 } = {}) {
  const list = (results || []).filter((r) => Number(r?.total) > 0).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const pct = (r) => Number(r.score || 0) / Number(r.total);
  const byCh = new Map();
  for (const r of list) {
    if (!r.chapter) continue;
    const k = `${r.subject || ""}|${r.chapter}`;
    const c = byCh.get(k) || { subject: r.subject || null, chapter: r.chapter, tests: 0, sum: 0 };
    c.tests++;
    c.sum += pct(r);
    byCh.set(k, c);
  }
  const weakChapters = [...byCh.values()]
    .map((c) => ({ subject: c.subject, chapter: c.chapter, tests: c.tests, pct: Math.round((c.sum / c.tests) * 100) }))
    .filter((c) => c.pct < 70)
    .sort((a, b) => a.pct - b.pct || b.tests - a.tests)
    .slice(0, chapters);
  const counts = new Map();
  for (const r of list) for (const t of r.wrongTopics || []) {
    const k = String(t).trim();
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const wrongTopics = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, topics).map(([topic, n]) => ({ topic, n }));
  const recent = list.slice(0, 5).map((r) => ({ at: r.ts || null, subject: r.subject || null, chapter: r.chapter || null, score: Number(r.score) || 0, total: Number(r.total) }));
  return { weakChapters, wrongTopics, recent, tests: list.length };
}

// Inactive students for the Follow up page: signed in (not guests), seen between minDays and
// maxDays ago, newest first. rows: lib/admin.js userRow()s.
export function inactiveRows(rows, { now = Date.now(), minDays = 7, maxDays = 60 } = {}) {
  const day = 86400000;
  return (rows || [])
    .filter((r) => r.method !== "Guest" && !r.disabled && r.lastSeenAt && now - r.lastSeenAt >= minDays * day && now - r.lastSeenAt <= maxDays * day)
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

// The student's latest questions from their saved chats (users/{uid}/conversations), newest first.
export function recentQuestions(conversations, limit = 5) {
  const out = [];
  for (const c of conversations || []) {
    for (const m of c.messages || []) {
      if (m?.role !== "user") continue;
      const text = String(m.content || "").trim();
      if (!text) continue;
      out.push({ text: text.slice(0, 600), at: Number(m.ts) || Number(c.ts) || 0, subject: m.subject || c.subject || null, photo: Boolean(m.imagePreview) });
    }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit);
}
