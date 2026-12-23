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
//        check step cross-checks them before any student sees one. A question with
//        basedOn { paper, index } is a "twin" from /api/pyq (PYQ By chapter); at most
//        TWIN_CAP are kept per real question.
//   POST /api/bank { action: "twins", exam, subject, chapter, puc?, basedOn: [{ paper, index }] }
//        → 200 { twins: [question + basedOn] }  verified twins this student hasn't seen, at most
//        one per real question; the app writes new ones (/api/pyq) only for the rest. Like
//        /api/pyq twins, these don't count against the daily bank allowance.
//
// Per mock: the exam+subject index and the picked chapters' files from the content-bank R2
// (lib/bankR2.js), then bankSeen + users in a Firestore transaction.
import crypto from "crypto";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { bankStore } from "../../lib/bankR2.js";
import { readBearerToken, isAnonymousToken, USAGE_KEY_HEADER } from "../../lib/guestQuota.js";
import { usageKeyValid } from "../../lib/usageKey.js";
import { mergePlans, planById, activePlanId } from "../../lib/plans.js";
import { trustedSubscriptions } from "../../lib/collegeLicense.js";
import { dayKey } from "../../lib/usage.js";
import { recordActivity, recordLimitHit } from "../../lib/activity.js";
import { FieldValue } from "firebase-admin/firestore";
import { realQuestion } from "../../lib/pyqQuestionStore.js";
import {
  findChapter, seenKey, pickIds, addSeen, bankAllowance, publicQuestion, cleanQuestion,
  pickTwins, twinRoom, refKey, STATUS, MISC_KEY,
} from "../../lib/bank.js";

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
const MAX_TWIN_REFS = 4;

// A real stored past-paper question (app bundle or bank), or null.
async function realRef(b) {
  const paper = String(b?.paper || "");
  const index = Number(b?.index);
  return (await realQuestion(paper, index).catch(() => null)) ? { paper, index } : null;
}

async function twins(who, body) {
  const exam = text(body.exam, 20);
  const subject = text(body.subject, 40);
  const ch = findChapter(subject, text(body.chapter, 200), body.puc === "1st" || body.puc === "2nd" ? body.puc : undefined);
  const refs = (await Promise.all((Array.isArray(body.basedOn) ? body.basedOn : []).slice(0, MAX_TWIN_REFS).map(realRef))).filter(Boolean);
  if (!exam || !ch || !refs.length) return { status: 200, body: { twins: [] } };
  const docs = await bankStore.readShard("questionBank", `${exam}_${subject}_${ch.chKey}`);
  const sKey = seenKey(exam, subject);
  const seenRef = adminDb.collection("bankSeen").doc(who.uid);
  return adminDb.runTransaction(async (tx) => {
    const seenDoc = (await tx.get(seenRef)).data() || {};
    const picked = pickTwins(docs, refs, seenDoc.seen?.[sKey] || []);
    if (picked.length) tx.set(seenRef, { seen: { [sKey]: addSeen(seenDoc.seen?.[sKey] || [], picked.map((d) => d.id)) }, updatedAt: Date.now() }, { merge: true });
    return { status: 200, body: { twins: picked.map((d) => ({ ...publicQuestion(d.id, d), basedOn: { paper: d.basedOn.paper, index: d.basedOn.index } })) } };
  });
}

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
  const index = await bankStore.getIndex(exam, subject);
  // Pick from the seen list read outside the transaction; the transaction re-checks the allowance.
  const pre = (await seenRef.get()).data() || {};
  const { ids: preIds, available } = pickIds(index, { chKey, count, seen: pre.seen?.[sKey] || [] });
  const stored = preIds.length ? await bankStore.getQuestions(exam, subject, preIds, index) : [];
  const verified = stored.filter((d) => d.status === STATUS.VERIFIED);

  const result = await adminDb.runTransaction(async (tx) => {
    const [seenSnap, userSnap] = await Promise.all([tx.get(seenRef), who.guest ? null : tx.get(adminDb.collection("users").doc(who.uid))]);
    const seenDoc = seenSnap.exists ? seenSnap.data() : {};
    const served = seenDoc.day?.key === today ? Number(seenDoc.day.served) || 0 : 0;
    const subs = who.guest ? {} : await trustedSubscriptions(userSnap?.exists ? userSnap.data().subscriptions : {}, () => tx.get(adminDb.collection("licenseSeats").doc(who.uid)), () => tx.get(adminDb.collection("seasonPasses").doc(who.uid)), () => tx.get(adminDb.collection("trials").doc(who.uid)));
    const plan = planById(plans, who.guest ? "free" : activePlanId(subs, now));
    const allowance = bankAllowance(plan, served);
    if (allowance === 0) return { status: 429, body: { code: "BANK_LIMIT", limit: plan.bankPracticePerDay, plan: plan.id } };

    const want = allowance == null ? count : Math.min(count, allowance);
    const seen = seenDoc.seen?.[sKey] || [];
    const questions = verified.slice(0, want).map((d) => publicQuestion(d.id, d));
    if (questions.length < Math.min(want, MIN_SERVE)) return { status: 200, body: { questions: [], short: true, available } };

    const newServed = served + questions.length;
    tx.set(seenRef, { day: { key: today, served: newServed }, seen: { [sKey]: addSeen(seen, questions.map((q) => q.id)) }, updatedAt: now }, { merge: true });
    return {
      status: 200,
      body: { questions, source: "bank", remainingToday: allowance == null ? null : Math.max(0, plan.bankPracticePerDay - newServed) },
    };
  });
  if (result.status === 200 && result.body.questions?.length) await recordActivity(adminDb, who.uid, { what: "bankPractice", n: result.body.questions.length });
  if (result.status === 429) await recordLimitHit(adminDb, (n) => FieldValue.increment(n), who.uid, "bankPractice");
  return result;
}

async function save(body) {
  const exam = text(body.exam, 20);
  const subject = text(body.subject, 40);
  if (!exam || !subject) return { status: 400, body: { error: "exam and subject are required" } };
  const ch = body.chapter ? findChapter(subject, text(body.chapter, 200)) : null;
  const raw = (Array.isArray(body.questions) ? body.questions : []).slice(0, MAX_SAVE);
  let list = (await Promise.all(raw.map(async (r) => {
    const q = cleanQuestion(r);
    return q && { q, ref: ch ? await realRef(r.basedOn) : null };
  }))).filter(Boolean);
  if (!list.length) return { status: 200, body: { saved: 0 } };
  const chKey = ch?.chKey || MISC_KEY;
  // Twins: keep at most TWIN_CAP per real question, so the check step's cost stays bounded.
  if (list.some((x) => x.ref)) {
    const docs = await bankStore.readShard("questionBank", `${exam}_${subject}_${chKey}`, { fresh: true });
    const room = new Map();
    list = list.filter(({ ref }) => {
      if (!ref) return true;
      const k = refKey(ref);
      if (!room.has(k)) room.set(k, twinRoom(docs, ref));
      if (room.get(k) <= 0) return false;
      room.set(k, room.get(k) - 1);
      return true;
    });
    if (!list.length) return { status: 200, body: { saved: 0 } };
  }
  const now = Date.now();
  const rand = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);
  // Unchecked questions aren't in the index yet; the script's check step adds verified ones.
  await bankStore.writeDocs(list.map(({ q, ref }) => ({
    collection: "questionBank",
    id: ref ? `tw-${rand()}` : `l-${rand()}`,
    data: {
      ...q,
      difficulty: q.difficulty || "Medium",
      exam,
      subject,
      puc: ch?.puc || null,
      chapter: ch?.chapter || null,
      chKey,
      status: STATUS.UNCHECKED,
      source: ref ? "twin" : "live",
      ...(ref ? { basedOn: ref } : {}),
      createdAt: now,
    },
  })));
  return { status: 200, body: { saved: list.length } };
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
    if (body.action !== "mock" && body.action !== "twins") return res.status(400).json({ error: "unknown_action" });

    const token = readBearerToken(req.headers.authorization);
    if (!token) return res.status(401).json({ error: "auth_required" });
    let decoded;
    try {
      decoded = await adminAuth.verifyIdToken(token);
    } catch {
      return res.status(401).json({ error: "auth_required" });
    }
    const who = { uid: decoded.uid, guest: isAnonymousToken(decoded) };
    const r = body.action === "twins" ? await twins(who, body) : await serve(who, body);
    return res.status(r.status).json(r.body);
  } catch (e) {
    console.error("Bank: failed:", e.message);
    return res.status(503).json({ error: "bank_unavailable" });
  }
}
