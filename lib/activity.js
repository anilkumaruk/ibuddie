// What each student did recently, for the admin Users page. Server-only, like aiUsage.
//
// activity/{uid} = { events: [{ at, what, n, inr? }] newest last, capped at ACTIVITY_CAP }
//   what: a feature key (ROUTE_LABELS / "bankPractice"); n: how many times in a row (repeats
//   within MERGE_MS fold into one line, e.g. a photo check + its doubt answer).
// Written by /api/usage "log" (every AI call) and /api/bank (bank practice). Never throws.

export const ACTIVITY_CAP = 30;
export const MERGE_MS = 2 * 60 * 1000;

// lib/ai/models.js ROUTES → what the team reads. Admin-only, so model names are fine here,
// but these describe the student's action, not the model.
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
