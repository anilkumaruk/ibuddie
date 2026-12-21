// Quiz battles: 1v1 with a friend (share a code), 1v1 with a random opponent (or Buddie bot
// when nobody else is searching), and classroom battles a teacher runs from the staff portal.
// Pure helpers shared by api/_routes/battle.js and its tests; no Firestore here.
//
// Collections (all written only by the server):
//   battles/{id}          the battle everyone in it watches live. Never holds the answer key
//                         until the battle is over. Players (and the hosting teacher) can read
//                         their own battle through one Firestore rule (BATTLE_RULE below).
//   battleKeys/{id}       { answers: [correctIndex…], explanations: […] }  server only
//   battles/{id}/answers/{uid}   classroom answers, one doc per student      server only
//   battleCodes/{CODE}    { battleId, at }  join codes
//   battleQueue/{exam_subject}  { battleId, uid, at }  random matchmaking
//   battleUsage/{uid}     { day, count }  Free's daily battles
//
// Scoring: a right answer is worth 100 points plus up to 100 for speed; a wrong or late
// answer is worth 0. 1v1: each player moves through the questions at their own pace, each one
// timed. Classroom: everyone gets the same question at the same moment, the teacher moves on.

export const BATTLE_RULE = `match /battles/{battleId} {
  allow read: if request.auth != null && request.auth.uid in resource.data.viewers;
}`;

export const MODES = ["friend", "random", "class"];
export const FREE_BATTLES_PER_DAY = 3;
export const ONE_V_ONE = { count: 10, seconds: 15 };
export const CLASS_COUNTS = [5, 10, 15, 20];
export const CLASS_SECONDS = [10, 15, 20, 30, 45];
export const GRACE_MS = 2500; // network delay allowance on each answer
export const START_DELAY_MS = 4000; // "3, 2, 1" before the first question
export const QUEUE_FRESH_MS = 20000; // a random-match search older than this is stale
export const BOT_AFTER_MS = 12000; // nobody found by then → Buddie bot may step in
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
export const CODE_LENGTH = 6;
export const BOT_UID = "buddie-bot";
export const BOT_NAME = "Buddie bot";
export const CLASS_MAX_PLAYERS = 150;
export const REVEAL_MS = 1200; // 1v1: the right answer shows this long before the next question's clock starts

// Same lists as lib/bank.js EXAM_SUBJECTS (kept here so the browser needn't load the bank code).
export const BATTLE_SUBJECTS = {
  NEET: ["Physics", "Chemistry", "Biology"],
  JEE: ["Physics", "Chemistry", "Mathematics"],
  KCET: ["Physics", "Chemistry", "Mathematics", "Biology"],
  Boards: ["Physics", "Chemistry", "Mathematics", "Biology"],
};

// Bank exams; a college class's "PUC" plays Boards questions.
export const BATTLE_EXAMS = { NEET: "NEET", JEE: "JEE", KCET: "KCET", Boards: "Boards", PUC: "Boards" };

export function newCode(random = Math.random) {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return s;
}

export function normalizeBattleCode(v) {
  const s = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c)) ? s : null;
}

// Points for one answer. elapsed and seconds in ms / s.
export function answerPoints(ok, elapsedMs, seconds) {
  if (!ok) return 0;
  const limit = seconds * 1000;
  const left = Math.max(0, Math.min(1, 1 - elapsedMs / limit));
  return 100 + Math.round(left * 100);
}

// Checks one 1v1 answer. player: { done, lastAt }. Returns { ok, points, elapsed, timely } or
// { error } when it's not this player's next question.
export function judgeAnswer({ battle, player, q, choice, key, now }) {
  if (battle.status !== "live") return { error: "This battle isn't running." };
  if (now < battle.startAt - 1000) return { error: "The battle hasn't started yet." };
  if (!player) return { error: "You're not in this battle." };
  if (player.finished) return { error: "You've already finished." };
  if (q !== player.done) return { error: "stale" };
  const from = questionStart(battle, player);
  const elapsed = Math.max(0, now - from);
  const timely = elapsed <= battle.sec * 1000 + GRACE_MS;
  const picked = Number.isInteger(choice) && choice >= 0 && choice <= 3 ? choice : -1;
  const ok = timely && picked === key;
  return { ok, points: answerPoints(ok, Math.min(elapsed, battle.sec * 1000), battle.sec), elapsed, timely, picked };
}

// When a player's current 1v1 question started: the battle start, or a short pause after
// their last answer (the pause shows them the right option).
export function questionStart(battle, player) {
  return Math.max(battle.startAt, player?.lastAt ? player.lastAt + REVEAL_MS : 0);
}

// When a 1v1 must be over even if someone left: every question used up, plus a little slack.
export function battleDeadline(battle) {
  return battle.startAt + battle.n * (battle.sec * 1000 + GRACE_MS + REVEAL_MS) + 3000;
}

// Buddie bot's run, decided when it joins: right about 55–75% of the time, 3–11 s a question.
// at = ms after the start when it answers question i. Visible to players (it shows the bot's
// progress); it reveals only whether the bot was right, never which option is correct.
export function botPlan(answers, seconds, random = Math.random) {
  const skill = 0.55 + random() * 0.2;
  let at = 0;
  return answers.map(() => {
    const ms = Math.round((3 + random() * Math.min(8, seconds - 4)) * 1000);
    at += ms;
    const ok = random() < skill;
    return { at, ok, points: answerPoints(ok, ms, seconds) };
  });
}

export function botTotals(plan) {
  return plan.reduce((t, a) => ({ score: t.score + a.points, correct: t.correct + (a.ok ? 1 : 0) }), { score: 0, correct: 0 });
}

// Final 1v1 result: highest score wins; equal scores → more correct; still equal → draw.
export function decideWinner(players) {
  const list = Object.entries(players).map(([uid, p]) => ({ uid, score: p.score || 0, correct: p.correct || 0 }));
  list.sort((a, b) => b.score - a.score || b.correct - a.correct);
  if (list.length < 2) return { winner: list[0]?.uid || null, draw: false, ranking: list };
  const draw = list[0].score === list[1].score && list[0].correct === list[1].correct;
  return { winner: draw ? null : list[0].uid, draw, ranking: list };
}

// Classroom: counts of each option for one question, from the answer docs.
export function optionCounts(answerDocs, q) {
  const counts = [0, 0, 0, 0];
  for (const d of answerDocs) {
    const c = d.answers?.[q]?.c;
    if (Number.isInteger(c) && c >= 0 && c <= 3) counts[c] += 1;
  }
  return counts;
}

// Classroom: everyone's totals, best first. answerDocs: [{ uid, name, answers }].
export function leaderboard(answerDocs, joined = {}) {
  const rows = new Map();
  for (const [uid, p] of Object.entries(joined)) rows.set(uid, { uid, name: p.name || "Student", score: 0, correct: 0 });
  for (const d of answerDocs) {
    const row = rows.get(d.uid) || { uid: d.uid, name: d.name || "Student", score: 0, correct: 0 };
    for (const a of Object.values(d.answers || {})) {
      row.score += a.pts || 0;
      row.correct += a.ok ? 1 : 0;
    }
    rows.set(d.uid, row);
  }
  return [...rows.values()].sort((a, b) => b.score - a.score || b.correct - a.correct || a.name.localeCompare(b.name));
}

// What the battle doc says about one player at the start.
export const freshPlayer = (name, extra = {}) => ({ name: String(name || "Student").slice(0, 40), score: 0, correct: 0, done: 0, lastAt: 0, finished: false, ...extra });

// Free plan: how many battles are left today. null = no cap.
export function battlesLeft(planId, usage, today) {
  if (planId && planId !== "free") return null;
  const used = usage?.day === today ? Number(usage.count) || 0 : 0;
  return Math.max(0, FREE_BATTLES_PER_DAY - used);
}

// ---------------------------------------------------------------- monthly leaderboard
// battleBoard/{YYYY-MM}/players/{uid}  { uid, name, points, wins, draws, losses, battles, updatedAt }
//                                      1v1 results only; written when a battle ends. Server only.
// battleBoard/{YYYY-MM}                { prize, winners: { [uid]: { place, name, given, givenAt, note } } }  admin
// battleBoardHidden/{uid}              { name, at, by }  kept off every leaderboard (cheats, test accounts)
//
// Points: win 3, draw 1, loss 0. A battle against Buddie bot counts half, so playing people
// matters more than farming the bot.
export const BOARD_POINTS = { win: 3, draw: 1, loss: 0 };
export const BOARD_SIZE = 20;

// One finished 1v1 → a row change for each human in it.
export function boardChanges(players, result) {
  const vsBot = Object.values(players).some((p) => p.bot);
  return Object.entries(players)
    .filter(([, p]) => !p.bot)
    .map(([uid, p]) => {
      const outcome = result.draw ? "draw" : result.winner === uid ? "win" : "loss";
      return { uid, name: p.name, outcome, points: BOARD_POINTS[outcome] * (vsBot ? 0.5 : 1) };
    });
}

// Best first: points, then wins, then fewer battles played, then whoever got there first.
export function rankBoard(rows, hidden = new Set()) {
  return rows
    .filter((r) => !hidden.has(r.uid))
    .sort((a, b) => (b.points || 0) - (a.points || 0) || (b.wins || 0) - (a.wins || 0) || (a.battles || 0) - (b.battles || 0) || (a.updatedAt || 0) - (b.updatedAt || 0))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export const firstName = (name) => String(name || "Student").trim().split(/\s+/)[0].slice(0, 20) || "Student";

export function prevMonth(month) {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ""));
