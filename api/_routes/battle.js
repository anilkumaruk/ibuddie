import crypto from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { activePlanId } from "../../lib/plans.js";
import { trustedSubscriptions } from "../../lib/collegeLicense.js";
import { dayKey, monthKey } from "../../lib/usage.js";
import { pickIds, indexDocId, publicQuestion, cleanQuestion, parseJsonArray, EXAM_SUBJECTS, STATUS } from "../../lib/bank.js";
import { mockSystem, planBatches, batchPrompt, looksUnsure } from "../../lib/mockWriter.js";
import { callModel } from "../../lib/ai/callModel.js";
import { recordCost } from "../../lib/costs.js";
import { readBoard } from "../../lib/battleBoard.js";
import {
  BATTLE_EXAMS, ONE_V_ONE, CLASS_COUNTS, CLASS_SECONDS, GRACE_MS, START_DELAY_MS, QUEUE_FRESH_MS, BOT_AFTER_MS,
  BOT_UID, BOT_NAME, CLASS_MAX_PLAYERS, newCode, normalizeBattleCode, judgeAnswer, battleDeadline, botPlan, botTotals,
  decideWinner, optionCounts, leaderboard, freshPlayer, battlesLeft, answerPoints,
  boardChanges, firstName, prevMonth, BOARD_SIZE,
} from "../../lib/battle.js";

// Quiz battles (lib/battle.js has the rules and the collections). POST { action, ... }:
//
// Students (signed in, not guests):
//   board                         → this month's leaderboard + last month's top 3
//   quota                         → { left, limit }            Free's battles left today (null = no cap)
//   create { exam, subject }      → { id, code }               1v1 with a friend: share the code
//   find   { exam, subject }      → { id, matched }            1v1 random: joins someone searching, or waits
//   bot    { id }                 → { ok }                     nobody came: Buddie bot steps in
//   join   { code }               → { id, mode }               friend battle or classroom battle
//   cancel { id }                 → { ok }                     host leaves a battle nobody joined
//   answer { id, q, choice }      → 1v1: { ok, correctIndex, points, finished } · class: { received }
//   finish { id }                 → { status }                 ends a 1v1 once both are done or time is up
//   get    { id }                 → { battle }                 same as the live doc (if the Firestore rule isn't in yet)
// Teachers / college admins (staff portal):
//   classCreate { classId, subject, count, seconds } → { id, code }
//   classNext   { id }   next question (or the first)     classReveal { id }  show the answer + leaderboard
//   classStatus { id }   → { answered, joined }           classEnd    { id }  final podium
//   classList   { classId } → { battles }                 recent battles of a class
//
// Free plans get 3 battles a day (counted when a battle starts); paid plans are unlimited and
// classroom battles never count. Questions come from the verified bank; if it's short, the AI
// writes the rest once per battle (logged in the cost report under "battle").

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);
const text = (v, max = 80) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const battles = () => adminDb.collection("battles");

async function getCaller(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in again.");
  let d;
  try { d = await adminAuth.verifyIdToken(token); } catch { throw new HttpError(401, "Your session expired. Please sign in again."); }
  if (d.firebase?.sign_in_provider === "anonymous") throw new HttpError(403, "Sign in to play battles.");
  return { uid: d.uid, name: text(d.name || "Student", 40) };
}

// The caller's first name as saved in their profile (falls back to the sign-in name).
async function displayName(caller) {
  const snap = await adminDb.collection("users").doc(caller.uid).get();
  const n = text(snap.exists ? snap.data().name : "", 40) || caller.name;
  return n.split(" ")[0] || "Student";
}

async function planOf(uid, tx) {
  const get = (ref) => (tx ? tx.get(ref) : ref.get());
  const user = await get(adminDb.collection("users").doc(uid));
  const subs = await trustedSubscriptions(user.exists ? user.data().subscriptions : {}, () => get(adminDb.collection("licenseSeats").doc(uid)), () => get(adminDb.collection("seasonPasses").doc(uid)), () => get(adminDb.collection("trials").doc(uid)));
  return activePlanId(subs, Date.now());
}

// Inside a transaction: refuses if the player has no battles left; returns a function that
// counts one (call it after all the transaction's reads).
async function useBattle(tx, uid) {
  const ref = adminDb.collection("battleUsage").doc(uid);
  const [usage, plan] = await Promise.all([tx.get(ref), planOf(uid, tx)]);
  const today = dayKey(Date.now());
  const left = battlesLeft(plan, usage.exists ? usage.data() : null, today);
  if (left === 0) throw new HttpError(429, "You've used today's 3 free battles. Upgrade for unlimited battles, or come back tomorrow.");
  return () => {
    if (left == null) return;
    const used = usage.exists && usage.data().day === today ? Number(usage.data().count) || 0 : 0;
    tx.set(ref, { day: today, count: used + 1 }, { merge: true });
  };
}

function cleanExamSubject(body) {
  const exam = BATTLE_EXAMS[text(body.exam, 20)] || "NEET";
  const subject = text(body.subject, 40);
  if (!EXAM_SUBJECTS[exam].includes(subject)) throw bad("Pick a subject for the battle.");
  return { exam, subject };
}

// ---------------------------------------------------------------- questions
async function makeQuestions(exam, subject, count, uid) {
  const out = [];
  const idx = await adminDb.collection("bankIndex").doc(indexDocId(exam, subject)).get();
  if (idx.exists) {
    const { ids } = pickIds(idx.data(), { count: count + 3 });
    if (ids.length) {
      const snaps = await adminDb.getAll(...ids.map((id) => adminDb.collection("questionBank").doc(id)));
      for (const s of snaps) {
        if (out.length >= count) break;
        if (s.exists && s.data().status === STATUS.VERIFIED) {
          const p = publicQuestion(s.id, s.data());
          out.push({ question: p.question, options: p.options, correctIndex: s.data().correctIndex, explanation: s.data().explanation || "" });
        }
      }
    }
  }
  if (out.length >= count) return out;

  // The bank is short: the AI writes the rest (once per battle, in parallel batches).
  const need = count - out.length;
  const plan = await planOf(uid).catch(() => "free");
  const system = mockSystem(exam, subject);
  const batches = planBatches({ subject, count: need });
  const results = await Promise.all(batches.map(async (b) => {
    try {
      const r = await callModel("mockTest", {
        system, messages: [{ role: "user", content: batchPrompt(b) }],
        onUsage: (u) => recordCost(adminDb, (n) => FieldValue.increment(n), { uid, plan, route: "battle", model: u.model, tokens: { in: u.in, out: u.out, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite } }).catch(() => {}),
      });
      if (!r.ok) return [];
      return parseJsonArray(r.text).map(cleanQuestion).filter((q) => q && !looksUnsure(q)).slice(0, b.count);
    } catch { return []; }
  }));
  for (const q of results.flat()) if (out.length < count) out.push({ question: q.question, options: q.options, correctIndex: q.correctIndex, explanation: q.explanation || "" });
  if (out.length < Math.min(count, 5)) throw new HttpError(503, "Couldn't get battle questions ready. Please try again in a minute.");
  return out;
}

// A unique join code, reserved in the same transaction as the battle.
async function reserveCode(tx) {
  for (let i = 0; i < 6; i++) {
    const code = newCode(() => crypto.randomInt(0, 1e9) / 1e9);
    const ref = adminDb.collection("battleCodes").doc(code);
    const snap = await tx.get(ref);
    if (!snap.exists || Date.now() - (snap.data().at || 0) > 86400000) return { code, ref };
  }
  throw new HttpError(503, "Please try again.");
}

// Writes a new battle + its answer key. Returns { id, code }.
async function createBattle({ mode, exam, subject, n, sec, host, hostName, questions, extra = {}, hostPlays = true, withCode = true }) {
  const ref = battles().doc();
  const keyRef = adminDb.collection("battleKeys").doc(ref.id);
  return adminDb.runTransaction(async (tx) => {
    const code = withCode ? await reserveCode(tx) : null;
    const now = Date.now();
    tx.set(ref, {
      mode, exam, subject, n: questions.length, sec, status: "waiting", createdAt: now, startAt: 0,
      hostUid: host, hostName, code: code?.code || null,
      questions: questions.map((q) => ({ question: q.question, options: q.options })),
      viewers: [host],
      players: hostPlays ? { [host]: freshPlayer(hostName) } : {},
      ...extra,
    });
    tx.set(keyRef, { answers: questions.map((q) => q.correctIndex), explanations: questions.map((q) => q.explanation || "") });
    if (code) tx.set(code.ref, { battleId: ref.id, at: now });
    void n;
    return { id: ref.id, code: code?.code || null };
  });
}

// ---------------------------------------------------------------- 1v1
async function quota(caller) {
  const [usage, plan] = await Promise.all([adminDb.collection("battleUsage").doc(caller.uid).get(), planOf(caller.uid)]);
  const left = battlesLeft(plan, usage.exists ? usage.data() : null, dayKey(Date.now()));
  return { left, limit: left == null ? null : 3 };
}

async function create(caller, body) {
  const { exam, subject } = cleanExamSubject(body);
  const q = await quota(caller);
  if (q.left === 0) throw new HttpError(429, "You've used today's 3 free battles. Upgrade for unlimited battles, or come back tomorrow.");
  const name = await displayName(caller);
  const questions = await makeQuestions(exam, subject, ONE_V_ONE.count, caller.uid);
  return createBattle({ mode: "friend", exam, subject, sec: ONE_V_ONE.seconds, host: caller.uid, hostName: name, questions });
}

// Starts a waiting 1v1 with a second player (a person or the bot). Inside a transaction.
async function startWith(tx, ref, battle, uid, name, extra = {}) {
  const now = Date.now();
  tx.update(ref, {
    status: "live", startAt: now + START_DELAY_MS,
    viewers: FieldValue.arrayUnion(uid),
    [`players.${uid}`]: freshPlayer(name, extra),
  });
  void battle;
}

async function find(caller, body) {
  const { exam, subject } = cleanExamSubject(body);
  const q = await quota(caller);
  if (q.left === 0) throw new HttpError(429, "You've used today's 3 free battles. Upgrade for unlimited battles, or come back tomorrow.");
  const name = await displayName(caller);
  const queueRef = adminDb.collection("battleQueue").doc(`${exam}_${subject}`);

  // Someone else searching right now? Join them.
  const joined = await adminDb.runTransaction(async (tx) => {
    const qs = await tx.get(queueRef);
    const entry = qs.exists ? qs.data() : null;
    if (!entry || entry.uid === caller.uid || Date.now() - entry.at > QUEUE_FRESH_MS) return null;
    const ref = battles().doc(entry.battleId);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().status !== "waiting") return null;
    const countMe = await useBattle(tx, caller.uid);
    const countHost = await useBattle(tx, entry.uid).catch(() => () => {});
    await startWith(tx, ref, snap.data(), caller.uid, name);
    tx.delete(queueRef);
    countMe(); countHost();
    return { id: ref.id, matched: true };
  });
  if (joined) return joined;

  // Nobody yet: make a battle and wait in the queue.
  const questions = await makeQuestions(exam, subject, ONE_V_ONE.count, caller.uid);
  const made = await createBattle({ mode: "random", exam, subject, sec: ONE_V_ONE.seconds, host: caller.uid, hostName: name, questions, withCode: false });
  await queueRef.set({ battleId: made.id, uid: caller.uid, at: Date.now() });
  return { id: made.id, matched: false };
}

async function bot(caller, body) {
  const ref = battles().doc(text(body.id, 40));
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, "Battle not found.");
    const b = snap.data();
    if (b.hostUid !== caller.uid || b.mode !== "random") throw new HttpError(403, "Not your battle.");
    if (b.status !== "waiting") return;
    if (Date.now() - b.createdAt < BOT_AFTER_MS - 1500) throw bad("Still looking for an opponent…");
    const keys = await tx.get(adminDb.collection("battleKeys").doc(ref.id));
    const queueRef = adminDb.collection("battleQueue").doc(`${b.exam}_${b.subject}`);
    const queue = await tx.get(queueRef);
    const count = await useBattle(tx, caller.uid);
    const plan = botPlan(keys.data().answers, b.sec);
    await startWith(tx, ref, b, BOT_UID, BOT_NAME, { bot: true, plan });
    if (queue.exists && queue.data().battleId === ref.id) tx.delete(queueRef);
    count();
  });
  return { ok: true };
}

async function join(caller, body) {
  const code = normalizeBattleCode(body.code);
  if (!code) throw bad("Check the code — it has 6 letters and numbers.");
  const codeSnap = await adminDb.collection("battleCodes").doc(code).get();
  if (!codeSnap.exists) throw new HttpError(404, "No battle with that code. Check it and try again.");
  const ref = battles().doc(codeSnap.data().battleId);
  const name = await displayName(caller);

  const first = await ref.get();
  if (!first.exists) throw new HttpError(404, "That battle has ended.");
  if (first.data().mode === "class") return joinClass(caller, name, ref, first.data());

  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const b = snap.data();
    if (b.players?.[caller.uid]) return { id: ref.id, mode: b.mode };
    if (b.status !== "waiting") throw new HttpError(409, "That battle has already started or ended.");
    const countMe = await useBattle(tx, caller.uid);
    const countHost = await useBattle(tx, b.hostUid).catch(() => () => {});
    await startWith(tx, ref, b, caller.uid, name);
    countMe(); countHost();
    return { id: ref.id, mode: b.mode };
  });
}

async function cancel(caller, body) {
  const ref = battles().doc(text(body.id, 40));
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const b = snap.data();
    if (b.hostUid !== caller.uid) throw new HttpError(403, "Not your battle.");
    if (b.status === "waiting") tx.update(ref, { status: "cancelled", endAt: Date.now() });
  });
  return { ok: true };
}

// Ends a 1v1: the bot's run counts in full; anyone who didn't finish keeps what they scored.
function finalizeUpdate(b, keys) {
  const players = { ...b.players };
  for (const [uid, p] of Object.entries(players)) if (p.bot) players[uid] = { ...p, ...botTotals(p.plan || []), done: b.n, finished: true };
  const result = decideWinner(players);
  const update = { status: "done", endAt: Date.now(), result: { winner: result.winner, draw: result.draw }, key: keys.answers, explanations: keys.explanations || [] };
  for (const [uid, p] of Object.entries(players)) if (p.bot) {
    update[`players.${uid}.score`] = p.score; update[`players.${uid}.correct`] = p.correct;
    update[`players.${uid}.done`] = p.done; update[`players.${uid}.finished`] = true;
  }
  return { update, changes: boardChanges(players, result) };
}

// Ends a 1v1 inside the transaction and adds the result to this month's leaderboard. The
// battle's status flips to "done" in the same transaction, so a result is never counted twice.
function finalize(tx, ref, b, keys) {
  const { update, changes } = finalizeUpdate(b, keys);
  tx.update(ref, update);
  const month = monthKey(update.endAt);
  const inc = (n) => FieldValue.increment(n);
  for (const c of changes) {
    tx.set(adminDb.collection("battleBoard").doc(month).collection("players").doc(c.uid), {
      uid: c.uid, name: c.name, updatedAt: update.endAt,
      points: inc(c.points), battles: inc(1),
      wins: inc(c.outcome === "win" ? 1 : 0), draws: inc(c.outcome === "draw" ? 1 : 0), losses: inc(c.outcome === "loss" ? 1 : 0),
    }, { merge: true });
  }
}

async function answer(caller, body) {
  const ref = battles().doc(text(body.id, 40));
  const q = Number(body.q);
  const choice = Number.isInteger(body.choice) ? body.choice : -1;
  const keyRef = adminDb.collection("battleKeys").doc(ref.id);
  const first = await ref.get();
  if (!first.exists) throw new HttpError(404, "Battle not found.");
  if (first.data().mode === "class") return answerClass(caller, ref, first.data(), q, choice);

  return adminDb.runTransaction(async (tx) => {
    const [snap, keySnap] = await Promise.all([tx.get(ref), tx.get(keyRef)]);
    const b = snap.data();
    const key = keySnap.data().answers;
    const player = b.players?.[caller.uid];
    const now = Date.now();
    const j = judgeAnswer({ battle: b, player, q, choice, key: key[q], now });
    if (j.error === "stale") return { ok: false, stale: true, done: player.done };
    if (j.error) throw new HttpError(409, j.error);
    const done = q + 1;
    const finished = done >= b.n;
    const p = `players.${caller.uid}`;
    const update = {
      [`${p}.score`]: (player.score || 0) + j.points,
      [`${p}.correct`]: (player.correct || 0) + (j.ok ? 1 : 0),
      [`${p}.done`]: done, [`${p}.lastAt`]: now, [`${p}.finished`]: finished,
      [`${p}.last`]: { q, ok: j.ok, points: j.points },
      [`${p}.picks.${q}`]: j.picked,
    };
    // Last human to finish ends the battle at once (the bot's remaining answers are fixed).
    if (finished) {
      const othersDone = Object.entries(b.players).every(([uid, o]) => uid === caller.uid || o.bot || o.finished);
      if (othersDone) {
        const merged = { ...b, players: { ...b.players, [caller.uid]: { ...player, score: update[`${p}.score`], correct: update[`${p}.correct`], done, finished } } };
        tx.update(ref, update);
        finalize(tx, ref, merged, keySnap.data());
        return { ok: j.ok, correctIndex: key[q], points: j.points, finished, at: now };
      }
    }
    tx.update(ref, update);
    return { ok: j.ok, correctIndex: key[q], points: j.points, finished, at: now };
  });
}

async function finish(caller, body) {
  const ref = battles().doc(text(body.id, 40));
  return adminDb.runTransaction(async (tx) => {
    const [snap, keySnap] = await Promise.all([tx.get(ref), tx.get(adminDb.collection("battleKeys").doc(ref.id))]);
    if (!snap.exists) throw new HttpError(404, "Battle not found.");
    const b = snap.data();
    if (!b.viewers?.includes(caller.uid)) throw new HttpError(403, "Not your battle.");
    if (b.mode === "class" || b.status !== "live") return { status: b.status };
    const humansDone = Object.values(b.players).every((p) => p.bot || p.finished);
    if (!humansDone && Date.now() < battleDeadline(b)) return { status: "live" };
    finalize(tx, ref, b, keySnap.data());
    return { status: "done" };
  });
}

async function get(caller, body) {
  const snap = await battles().doc(text(body.id, 40)).get();
  if (!snap.exists) throw new HttpError(404, "Battle not found.");
  const b = snap.data();
  if (!b.viewers?.includes(caller.uid)) throw new HttpError(403, "Not your battle.");
  return { battle: { id: snap.id, ...b } };
}

// ---------------------------------------------------------------- classroom
async function staffClass(caller, classId) {
  const m = await adminDb.collection("memberships").doc(caller.uid).get();
  const mem = m.exists ? m.data() : null;
  if (!mem || !["teacher", "admin"].includes(mem.role)) throw new HttpError(403, "Only teachers can run classroom battles.");
  const cls = await adminDb.collection("colleges").doc(mem.collegeId).collection("classes").doc(text(classId, 60)).get();
  if (!cls.exists) throw new HttpError(404, "That class no longer exists.");
  if (mem.role === "teacher" && cls.data().teacherUid !== caller.uid) throw new HttpError(403, "You can only run battles for your own classes.");
  return { mem, cls: { id: cls.id, ...cls.data() } };
}

async function hostBattle(caller, id) {
  const ref = battles().doc(text(id, 40));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, "Battle not found.");
  const b = snap.data();
  if (b.mode !== "class" || b.hostUid !== caller.uid) throw new HttpError(403, "Not your battle.");
  return { ref, b };
}

async function classCreate(caller, body) {
  const { mem, cls } = await staffClass(caller, body.classId);
  const exam = BATTLE_EXAMS[cls.exam] || "Boards";
  const subject = text(body.subject, 40);
  if (!EXAM_SUBJECTS[exam].includes(subject)) throw bad("Pick a subject.");
  const count = CLASS_COUNTS.includes(Number(body.count)) ? Number(body.count) : 10;
  const sec = CLASS_SECONDS.includes(Number(body.seconds)) ? Number(body.seconds) : 20;
  const questions = await makeQuestions(exam, subject, count, caller.uid);
  return createBattle({
    mode: "class", exam, subject, sec, host: caller.uid, hostName: text(caller.name, 40), questions, hostPlays: false,
    extra: { collegeId: mem.collegeId, classId: cls.id, className: text(cls.name, 60), current: { index: -1, state: "lobby", startAt: 0 }, reveal: {}, stats: {}, board: [] },
  });
}

async function joinClass(caller, name, ref, b) {
  const m = await adminDb.collection("memberships").doc(caller.uid).get();
  const mem = m.exists ? m.data() : null;
  if (b.players?.[caller.uid]) return { id: ref.id, mode: "class" };
  if (!mem || mem.role !== "student" || mem.classId !== b.classId) throw new HttpError(403, `This battle is for ${b.className || "another class"}. Join that class in My College first.`);
  if (b.status === "done" || b.status === "cancelled") throw new HttpError(409, "That battle has ended.");
  if (Object.keys(b.players || {}).length >= CLASS_MAX_PLAYERS) throw new HttpError(409, "This battle is full.");
  await ref.update({ viewers: FieldValue.arrayUnion(caller.uid), [`players.${caller.uid}`]: { name: text(mem.name, 40) || name, score: 0, correct: 0 } });
  return { id: ref.id, mode: "class" };
}

async function answerClass(caller, ref, b, q, choice) {
  if (!b.players?.[caller.uid]) throw new HttpError(403, "Join the battle first.");
  const cur = b.current || {};
  const now = Date.now();
  if (b.status !== "live" || cur.state !== "question" || cur.index !== q) throw new HttpError(409, "That question is closed.");
  if (now > cur.startAt + b.sec * 1000 + GRACE_MS) throw new HttpError(409, "Time's up for that question.");
  const key = (await adminDb.collection("battleKeys").doc(ref.id).get()).data().answers[q];
  const picked = Number.isInteger(choice) && choice >= 0 && choice <= 3 ? choice : -1;
  const ok = picked === key;
  const elapsed = Math.max(0, now - cur.startAt);
  const pts = answerPoints(ok, Math.min(elapsed, b.sec * 1000), b.sec);
  const aRef = ref.collection("answers").doc(caller.uid);
  await adminDb.runTransaction(async (tx) => {
    const a = await tx.get(aRef);
    if (a.exists && a.data().answers?.[q]) return; // first answer counts
    tx.set(aRef, { uid: caller.uid, name: b.players[caller.uid].name, lastQ: q, answers: { [q]: { c: picked, ok, pts, ms: elapsed } } }, { merge: true });
  });
  return { received: true };
}

async function classNext(caller, body) {
  const { ref, b } = await hostBattle(caller, body.id);
  if (b.status === "done") return { ok: true };
  const next = (b.current?.index ?? -1) + 1;
  if (next >= b.n) return classEnd(caller, body);
  await ref.update({ status: "live", startAt: b.startAt || Date.now(), current: { index: next, state: "question", startAt: Date.now() + 1500 } });
  return { ok: true };
}

async function boardFor(ref, b) {
  const docs = (await ref.collection("answers").get()).docs.map((d) => d.data());
  return { docs, board: leaderboard(docs, b.players) };
}

async function classReveal(caller, body) {
  const { ref, b } = await hostBattle(caller, body.id);
  const i = b.current?.index ?? -1;
  if (i < 0 || b.current.state !== "question") return { ok: true };
  const [keys, { docs, board }] = await Promise.all([adminDb.collection("battleKeys").doc(ref.id).get(), boardFor(ref, b)]);
  const update = {
    current: { ...b.current, state: "reveal" },
    [`reveal.${i}`]: keys.data().answers[i],
    [`stats.${i}`]: optionCounts(docs, i),
    board: board.slice(0, 50).map((r) => ({ uid: r.uid, name: r.name, score: r.score, correct: r.correct })),
  };
  for (const r of board) { update[`players.${r.uid}.score`] = r.score; update[`players.${r.uid}.correct`] = r.correct; }
  await ref.update(update);
  return { ok: true };
}

async function classStatus(caller, body) {
  const { ref, b } = await hostBattle(caller, body.id);
  const i = b.current?.index ?? -1;
  const answered = i < 0 ? 0 : (await ref.collection("answers").where("lastQ", "==", i).count().get()).data().count;
  return { answered, joined: Object.keys(b.players || {}).length };
}

async function classEnd(caller, body) {
  const { ref, b } = await hostBattle(caller, body.id);
  if (b.status === "done") return { ok: true };
  const [keys, { board }] = await Promise.all([adminDb.collection("battleKeys").doc(ref.id).get(), boardFor(ref, b)]);
  const update = {
    status: "done", endAt: Date.now(), current: { ...(b.current || {}), state: "ended" },
    board: board.slice(0, 50).map((r) => ({ uid: r.uid, name: r.name, score: r.score, correct: r.correct })),
    key: keys.data().answers, explanations: keys.data().explanations || [],
  };
  for (const r of board) { update[`players.${r.uid}.score`] = r.score; update[`players.${r.uid}.correct`] = r.correct; }
  await ref.update(update);
  return { ok: true };
}

async function classList(caller, body) {
  const { cls } = await staffClass(caller, body.classId);
  const snap = await battles().where("classId", "==", cls.id).limit(40).get();
  const list = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((b) => b.mode === "class")
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 10)
    .map((b) => ({ id: b.id, subject: b.subject, n: b.n, status: b.status, createdAt: b.createdAt, code: b.code, players: Object.keys(b.players || {}).length, top: (b.board || []).slice(0, 3) }));
  return { battles: list };
}

// ---------------------------------------------------------------- monthly leaderboard
// Top players (first names only), the admin's prize text, your own place, and last month's top 3.
const publicRow = (r) => ({ rank: r.rank, name: firstName(r.name), points: r.points || 0, wins: r.wins || 0, battles: r.battles || 0 });

async function board(caller) {
  const month = monthKey(Date.now());
  const [cur, last, mineSnap] = await Promise.all([
    readBoard(month),
    readBoard(prevMonth(month), { limit: 3 }),
    adminDb.collection("battleBoard").doc(month).collection("players").doc(caller.uid).get(),
  ]);
  let me = null;
  if (mineSnap.exists && !cur.hide.has(caller.uid)) {
    const mine = mineSnap.data();
    const listed = cur.rows.find((r) => r.uid === caller.uid);
    const rank = listed ? listed.rank
      : (await cur.ref.collection("players").where("points", ">", mine.points || 0).count().get()).data().count + 1;
    me = { ...publicRow({ ...mine, rank }), listed: !!listed && listed.rank <= BOARD_SIZE };
  }
  return {
    month,
    prize: cur.meta.prize || "",
    top: cur.rows.slice(0, BOARD_SIZE).map((r) => ({ ...publicRow(r), me: r.uid === caller.uid })),
    me,
    last: { month: prevMonth(month), top: last.rows.slice(0, 3).map(publicRow) },
  };
}

const ACTIONS = { board, quota, create, find, bot, join, cancel, answer, finish, get, classCreate, classNext, classReveal, classStatus, classEnd, classList };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "no-store");
  let body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  try {
    if (!Object.hasOwn(ACTIONS, body.action)) throw bad("Unknown action");
    const caller = await getCaller(req);
    return res.status(200).json({ ...(await ACTIONS[body.action](caller, body)), serverNow: Date.now() });
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, serverNow: Date.now() });
    console.error(`battle ${body.action} error:`, err);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
