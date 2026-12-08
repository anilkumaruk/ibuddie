// Content bank for students (AI_COST_PLAN_SPEC.md §4, §6). No AI runs here: questions come from
// questionBank, already written and cross-checked by scripts/build-content-bank.js. Bank content
// never counts against a plan's AI limits; Free gets plan.bankPracticePerDay (10) questions a day.
//
//   POST /api/bank { action: "mock", exam, subject, chapter?, puc?, count }
//        → 200 { questions, source: "bank", remainingToday }   (remainingToday null = no cap)
//        → 200 { questions: [], short: true, available }        bank too thin — the app falls back to live
//        → 429 { code: "BANK_LIMIT", limit }                    Free's daily bank questions used up
//   POST /api/bank { action: "save", exam, subject, chapter?, questions }
//        Server-to-server only (X-Usage-Key): a live mock's questions go into the bank as
//        "unchecked" (spec §4 "save generated questions into the bank too"); the script's
//        check step cross-checks them before any student sees one.
//   POST /api/bank { action: "lecture", code }        → { lecture: { code, title, script } | null }
//   POST /api/bank { action: "lectures", subject }    → { codes: [...] } topics with an AI lecture ready
//   POST /api/bank { action: "lecture-save", code, script }  server-to-server (X-Usage-Key), from
//        /api/lecture once a new lecture is complete. Never overwrites an existing one.
//
// Firestore per mock: bankSeen + users (transaction), 1 bankIndex doc, then the picked questions.
import crypto from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { readBearerToken, isAnonymousToken, USAGE_KEY_HEADER } from "../../lib/guestQuota.js";
import { usageKeyValid } from "../../lib/usageKey.js";
import { mergePlans, planById, activePlanId } from "../../lib/plans.js";
import { dayKey } from "../../lib/usage.js";
import {
  findChapter, indexDocId, seenKey, pickIds, addSeen, bankAllowance, publicQuestion, cleanQuestion,
  STATUS, MISC_KEY,
} from "../../lib/bank.js";
import { topicInfo } from "../../lib/lessonVideos.js";
import { cleanLecture } from "../../lib/lecture.js";

const MIN_SERVE = 5; // fewer verified questions than this → let the app generate instead
const MAX_SAVE = 15;

let plansCache = { at: 0, plans: null };
async function loadPlans() {
  if (plansCache.plans && Date.now() - plansCache.at < 60000) return plansCache.plans;
  const snap = await adminDb.collection("adminConfig").doc("plans").get();
  plansCache = { at: Date.now(), plans: mergePlans(snap.exists ? snap.data().plans || {} : {}) };
  return plansCache.plans;
}

function parseBody(body) {
  if (typeof body !== "string") return body || {};
  try {
    return JSON.parse(body);
  } catch {
    return {};
  }
}

const text = (v, max = 120) => String(v ?? "").trim().slice(0, max);

async function serve(who, body) {
  const exam = text(body.exam, 20);
  const subject = text(body.subject, 40);
  const count = Math.min(Math.max(parseInt(body.count, 10) || 10, 3), 15);
  let chKey = null;
  if (body.chapter) {
    const ch = findChapter(subject, text(body.chapter, 200), body.puc === "1st" || body.puc === "2nd" ? body.puc : undefined);
    if (!ch) return { status: 200, body: { questions: [], short: true, available: 0 } };
    chKey = ch.chKey;
  }

  const plans = await loadPlans();
  const now = Date.now();
  const today = dayKey(now);
  const sKey = seenKey(exam, subject);
  const seenRef = adminDb.collection("bankSeen").doc(who.uid);
  const indexSnap = await adminDb.collection("bankIndex").doc(indexDocId(exam, subject)).get();
  const index = indexSnap.exists ? indexSnap.data() : null;

  return adminDb.runTransaction(async (tx) => {
    const [seenSnap, userSnap] = await Promise.all([tx.get(seenRef), who.guest ? null : tx.get(adminDb.collection("users").doc(who.uid))]);
    const seenDoc = seenSnap.exists ? seenSnap.data() : {};
    const served = seenDoc.day?.key === today ? Number(seenDoc.day.served) || 0 : 0;
    const plan = planById(plans, who.guest ? "free" : activePlanId(userSnap?.exists ? userSnap.data().subscriptions || {} : {}, now));
    const allowance = bankAllowance(plan, served);
    if (allowance === 0) return { status: 429, body: { code: "BANK_LIMIT", limit: plan.bankPracticePerDay, plan: plan.id } };

    const want = allowance == null ? count : Math.min(count, allowance);
    const seen = seenDoc.seen?.[sKey] || [];
    const { ids, available } = pickIds(index, { chKey, count: want, seen });
    if (ids.length < Math.min(want, MIN_SERVE)) return { status: 200, body: { questions: [], short: true, available } };

    const snaps = await tx.getAll(...ids.map((id) => adminDb.collection("questionBank").doc(id)));
    const questions = snaps.filter((s) => s.exists && s.data().status === STATUS.VERIFIED).map((s) => publicQuestion(s.id, s.data()));
    if (questions.length < Math.min(want, MIN_SERVE)) return { status: 200, body: { questions: [], short: true, available } };

    const newServed = served + questions.length;
    tx.set(seenRef, { day: { key: today, served: newServed }, seen: { [sKey]: addSeen(seen, questions.map((q) => q.id)) }, updatedAt: now }, { merge: true });
    return {
      status: 200,
      body: { questions, source: "bank", remainingToday: allowance == null ? null : Math.max(0, plan.bankPracticePerDay - newServed) },
    };
  });
}

async function save(body) {
  const exam = text(body.exam, 20);
  const subject = text(body.subject, 40);
  if (!exam || !subject) return { status: 400, body: { error: "exam and subject are required" } };
  const ch = body.chapter ? findChapter(subject, text(body.chapter, 200)) : null;
  const list = (Array.isArray(body.questions) ? body.questions : []).slice(0, MAX_SAVE).map(cleanQuestion).filter(Boolean);
  if (!list.length) return { status: 200, body: { saved: 0 } };
  const batch = adminDb.batch();
  const now = Date.now();
  for (const q of list) {
    // Unchecked questions aren't in bankIndex yet; the script's check step adds verified ones.
    batch.set(adminDb.collection("questionBank").doc(`l-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`), {
      ...q,
      difficulty: q.difficulty || "Medium",
      exam,
      subject,
      puc: ch?.puc || null,
      chapter: ch?.chapter || null,
      chKey: ch?.chKey || MISC_KEY,
      status: STATUS.UNCHECKED,
      source: "live",
      createdAt: now,
    });
  }
  await batch.commit();
  return { status: 200, body: { saved: list.length } };
}

async function saveLecture(body) {
  const info = topicInfo(body.code);
  const lecture = cleanLecture(body.script);
  if (!info || !lecture.ok) return { status: 400, body: { error: "bad_lecture" } };
  const ref = adminDb.collection("lectureLibrary").doc(info.code);
  const saved = await adminDb.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false; // two students wrote it at once: keep the first
    tx.set(ref, {
      code: info.code, subject: info.subject, year: info.year, chapterNo: info.chapterNo, chapter: info.chapter, title: info.title,
      script: lecture.script, words: lecture.words, source: "live", createdAt: Date.now(),
    });
    tx.set(adminDb.collection("lectureIndex").doc(info.subject), { codes: FieldValue.arrayUnion(info.code), updatedAt: Date.now() }, { merge: true });
    return true;
  });
  return { status: 200, body: { saved } };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "no-store");
  const body = parseBody(req.body);

  try {
    if (body.action === "save") {
      if (!usageKeyValid(req.headers[USAGE_KEY_HEADER.toLowerCase()])) return res.status(403).json({ error: "forbidden" });
      const r = await save(body);
      return res.status(r.status).json(r.body);
    }
    if (body.action === "lecture-save") {
      if (!usageKeyValid(req.headers[USAGE_KEY_HEADER.toLowerCase()])) return res.status(403).json({ error: "forbidden" });
      const r = await saveLecture(body);
      return res.status(r.status).json(r.body);
    }
    if (!["mock", "lecture", "lectures"].includes(body.action)) return res.status(400).json({ error: "unknown_action" });

    const token = readBearerToken(req.headers.authorization);
    if (!token) return res.status(401).json({ error: "auth_required" });
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(token);
    } catch {
      return res.status(401).json({ error: "auth_required" });
    }
    if (body.action === "lecture") {
      const info = topicInfo(body.code);
      if (!info) return res.status(400).json({ error: "unknown_topic" });
      const snap = await adminDb.collection("lectureLibrary").doc(info.code).get();
      const d = snap.exists ? snap.data() : null;
      return res.status(200).json({ lecture: d ? { code: d.code, title: d.title, script: d.script } : null });
    }
    if (body.action === "lectures") {
      const subject = text(body.subject, 40);
      const snap = subject ? await adminDb.collection("lectureIndex").doc(subject).get() : null;
      return res.status(200).json({ codes: snap?.exists ? snap.data().codes || [] : [] });
    }
    const r = await serve({ uid: decoded.uid, guest: isAnonymousToken(decoded) }, body);
    return res.status(r.status).json(r.body);
  } catch (e) {
    console.error("Bank: failed:", e.message);
    return res.status(503).json({ error: "bank_unavailable" });
  }
}
