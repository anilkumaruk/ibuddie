#!/usr/bin/env node
// Fills the content bank (AI_COST_PLAN_SPEC.md §6). Run locally from the repo root; never deployed.
//
//   node scripts/build-content-bank.js plan                  what's left and what it would cost — spends nothing
//   node scripts/build-content-bank.js questions [filters]   MCQs → questionBank (Message Batches API, 50% off)
//   node scripts/build-content-bank.js topics [filters]      one important-topics doc per chapter → importantTopics
//   node scripts/build-content-bank.js pyq                   step-by-step solutions for the stored papers → pyqSolutions
//   node scripts/build-content-bank.js lectures [filters]    AI lecture scripts → lectureLibrary (topics with no video)
//   node scripts/build-content-bank.js check [--limit N]     second-model check of everything "unchecked"
//   node scripts/build-content-bank.js resume                collect batches that were still running
//
//   filters: --exam NEET  --subject Physics  --year 2nd  --limit 5   (--limit = at most N requests; do a small run first)
//
// Every paid step prints its estimated cost and waits for you to type "yes".
//
// Resumable: items already in Firestore are skipped, results are written in chunks, and batch ids
// are kept in .content-bank/state.json (git-ignored) with each batch's raw results beside them, so
// Ctrl-C or a crash never pays twice — run `resume` to pick up a batch that's still running.
//
// Accuracy (spec §6.2): new items are "unchecked". `check` sends ONLY the question text and its
// options to the second model, which solves it on its own. Same answer → "verified" (students
// see it); different → "needsReview" (hidden until checked on the admin Content bank page).
// Nothing about any student ever goes to the checker. Run `check` off-peak: the checker charges
// double 06:30–09:30 and 11:30–15:30 IST on weekdays, and the script asks before running then.
//
// Needs in .env.local: ANTHROPIC_API_KEY, DEEPSEEK_API_KEY (local only — not on Vercel),
// FIREBASE_SERVICE_ACCOUNT_KEY.

import fs from "fs";
import path from "path";
import readline from "readline";

const ROOT = process.cwd();
const STATE_DIR = path.join(ROOT, ".content-bank");
const STATE_FILE = path.join(STATE_DIR, "state.json");

// .env.local → process.env (without overriding what's already set).
function loadEnv() {
  try {
    for (const line of fs.readFileSync(path.join(ROOT, ".env.local"), "utf8").split("\n")) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m || process.env[m[1]]) continue;
      let v = m[2];
      if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1);
      process.env[m[1]] = v;
    }
  } catch {
    /* no .env.local: rely on the shell */
  }
}
loadEnv();

const { adminDb } = await import("../lib/firebaseadmin.js");
const { FieldValue } = await import("firebase-admin/firestore");
const { callCostInr } = await import("../lib/ai/prices.js");
const { recordCost } = await import("../lib/costs.js");
const { writeChunked } = await import("../lib/bankStore.js");
const { STORED_PYQ_PAPERS } = await import("../src/data/pyqPapers.js");
const bank = await import("../lib/bank.js");
const { allTopics, LESSON_VIDEO_COLLECTION } = await import("../lib/lessonVideos.js");
const { LECTURE_SYSTEM, lectureUserPrompt, cleanLecture } = await import("../lib/lecture.js");
const { STATUS, DIFFICULTIES, QUESTIONS_PER_REQUEST, bankChapters, pucLabel, cleanQuestion, cleanTopicChapter, parseJsonArray, parseJsonObject, parseAnswerLetter, checkerPrompt, checkedStatus, LETTERS } = bank;

const WRITER = "claude-sonnet-5-5";
const WRITER_PRICE = "claude-sonnet-5-5:batch";
const CHECKER = "deepseek-v4-pro";
const ANTHROPIC = "https://api.anthropic.com/v1";
const DEEPSEEK = "https://api.deepseek.com/chat/completions";

// Rough tokens per request, for the estimate (output includes the writer's thinking). Real
// usage is logged after each batch, so check the admin AI costs page after a small run.
const EST = {
  question: { in: 900, out: 7000 },
  topic: { in: 700, out: 3500 },
  pyq: { in: 600, out: 2500 },
  check: { in: 300, out: 2000 },
  lecture: { in: 700, out: 3500 },
};

// ---- small helpers ----------------------------------------------------------------------

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const filters = { exam: flag("exam"), subject: flag("subject") };
const limit = flag("limit") ? Math.max(1, parseInt(flag("limit"), 10)) : Infinity;
const inr = (x) => `₹${Math.round(x).toLocaleString("en-IN")}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function need(key) {
  if (!process.env[key]) {
    console.error(`${key} isn't set. Add it to .env.local.`);
    process.exit(1);
  }
  return process.env[key];
}

async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise((r) => rl.question(question, r));
  rl.close();
  return answer.trim().toLowerCase();
}

async function confirm(what) {
  if ((await ask(`${what}\nType "yes" to go ahead: `)) !== "yes") {
    console.log("Stopped. Nothing was sent.");
    process.exit(0);
  }
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { batches: [] };
  }
}
function writeState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

const writerCost = (n, e) => n * callCostInr(WRITER_PRICE, e);
const checkerCost = (n) => n * callCostInr(CHECKER, EST.check);

// Peak hours for the checker (prices double): weekdays 06:30–09:30 and 11:30–15:30 IST.
function checkerPeak(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return day >= 1 && day <= 5 && ((mins >= 390 && mins < 570) || (mins >= 690 && mins < 930));
}

// ---- prompts ----------------------------------------------------------------------------

const EXAM_NOTES = {
  NEET: "NEET (UG): single-correct MCQs; conceptual understanding and short numericals; NCERT-aligned.",
  JEE: "JEE Main: single-correct MCQs; multi-step problems that combine ideas; harder numericals.",
  KCET: "Karnataka CET: single-correct MCQs answered fast; direct application of formulas and facts.",
  Boards: "Karnataka 2nd PUC board exam MCQs: textbook-level, one idea per question.",
};

const QUESTION_SYSTEM = `You write multiple-choice practice questions for iBuddie, an exam-prep app for Karnataka PUC students preparing for NEET, JEE Main, KCET and the PUC board exams.

Rules:
- Original questions only, in the style and difficulty of the named exam. Never reproduce, or claim to reproduce, a real past paper.
- Every question must come from the named chapter of the named syllabus year.
- Exactly four options with exactly one correct. Wrong options should be plausible mistakes. Never use "all of the above" or "none of the above".
- Numericals: choose values that give clean answers and state the units.
- Write maths in plain text with Unicode (x², √, π, ×, →, ½, Δ). No LaTeX, no markdown.
- Solve each question fully before writing it, then check that the option at correctIndex is right.
- "explanation": the clean worked solution in 2–4 sentences. No hedging, no "wait" or "let me recheck".
- Spread the correct answer across A, B, C and D, and cover different sub-topics of the chapter.
- "topic": the sub-topic in 2–5 words.

Exam styles:
${Object.values(EXAM_NOTES).map((n) => `- ${n}`).join("\n")}

Output ONLY a JSON array, no code fences, no other text:
[{"question": "...", "options": ["...", "...", "...", "..."], "correctIndex": 0, "explanation": "...", "topic": "..."}]`;

const TOPIC_SYSTEM = `You are an exam-strategy mentor for iBuddie, an exam-prep app for Karnataka PUC students.
For the ONE chapter named, say how much weight it carries in the named exam and list its 2 to 4 most important topics.
"weightage": "High", "Medium" or "Low" for this chapter in this exam (add a rough % only if you are confident).
For each topic: "why" — one sentence on why it matters or how often it's tested; "focus" — one sentence on what exactly to master; "sampleQuestions" — exactly 2 short original practice questions in the exam's style (not reproductions of real past papers).
Plain text, Unicode for maths, no LaTeX, no markdown. Keep every sentence concise.
Output ONLY a JSON object, no code fences:
{"weightage": "High", "topics": [{"topic": "...", "why": "...", "focus": "...", "sampleQuestions": ["...", "..."]}]}`;

const PYQ_SYSTEM = `You write step-by-step solutions for iBuddie, an exam-prep app for Indian students.
You are given one multiple-choice question and its four options. Solve it yourself from first principles.
"solution": a clear step-by-step solution in 3–6 short sentences that ends with the correct option. Plain text, Unicode for maths, no LaTeX, no markdown, no hedging.
"answer": the letter of the correct option.
Output ONLY a JSON object, no code fences:
{"answer": "B", "solution": "..."}`;

const CHECK_SYSTEM = `Solve the multiple-choice question below on your own. Think it through carefully.
End your reply with one final line, exactly: ANSWER: <letter>`;

function writerRequest(custom_id, system, user, maxTokens = 16000) {
  return {
    custom_id,
    params: {
      model: WRITER,
      max_tokens: maxTokens,
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: user }],
    },
  };
}

// ---- work lists (what's missing from Firestore) -----------------------------------------

async function existingIds(collection, field = null) {
  let q = adminDb.collection(collection);
  q = field ? q.select(field) : q.select();
  const snap = await q.get();
  return snap.docs.map((d) => (field ? d.get(field) : d.id));
}

async function questionJobs() {
  const have = new Set(await existingIds("questionBank", "slot"));
  const jobs = [];
  for (const ch of bankChapters(filters)) {
    for (const [d, difficulty] of Object.entries(DIFFICULTIES)) {
      const slot = `q-${ch.base}-${d}`;
      if (have.has(slot)) continue;
      jobs.push({
        id: slot,
        meta: { kind: "question", slot, exam: ch.exam, subject: ch.subject, puc: ch.puc, chapter: ch.chapter, chKey: ch.chKey, difficulty },
        request: writerRequest(slot, QUESTION_SYSTEM, `Exam: ${ch.exam}\nSubject: ${ch.subject} — ${pucLabel(ch.puc)} syllabus\nChapter: "${ch.chapter}"\nDifficulty: ${difficulty}\nWrite ${QUESTIONS_PER_REQUEST} questions.`),
      });
    }
  }
  return jobs;
}

async function topicJobs() {
  const have = new Set(await existingIds("importantTopics"));
  return bankChapters(filters)
    .map((ch) => ({ ch, id: `t-${ch.base}` }))
    .filter(({ id }) => !have.has(id))
    .map(({ ch, id }) => ({
      id,
      meta: { kind: "topic", exam: ch.exam, subject: ch.subject, puc: ch.puc, chapter: ch.chapter, chKey: ch.chKey },
      request: writerRequest(id, TOPIC_SYSTEM, `Exam: ${ch.exam}\nSubject: ${ch.subject} — ${pucLabel(ch.puc)} syllabus\nChapter: "${ch.chapter}"`, 8000),
    }));
}

// Lectures are only offered on topics without a video, so those are the ones worth writing.
async function lectureJobs() {
  const have = new Set(await existingIds("lectureLibrary"));
  const videos = new Set();
  for (const snap of await Promise.all(["Physics", "Chemistry", "Mathematics", "Biology"].map((s) => adminDb.collection(LESSON_VIDEO_COLLECTION).doc(s).get()))) {
    for (const l of snap.exists ? snap.data().lessons || [] : []) if (Object.keys(l.variants || {}).length) videos.add(l.code);
  }
  const year = flag("year");
  return allTopics()
    .filter((t) => (!filters.subject || t.subject === filters.subject) && (!year || t.year === year) && !have.has(t.code) && !videos.has(t.code))
    .map((t) => ({
      id: t.code,
      meta: { kind: "lecture", code: t.code, subject: t.subject, year: t.year, chapterNo: t.chapterNo, chapter: t.chapter, title: t.title },
      request: writerRequest(`l-${t.code.replace(".", "_")}`, LECTURE_SYSTEM, lectureUserPrompt(t), 9000),
    }));
}

async function pyqJobs() {
  const have = new Set(await existingIds("pyqSolutions"));
  const jobs = [];
  for (const [paper, qs] of Object.entries(STORED_PYQ_PAPERS)) {
    if (filters.exam && !paper.startsWith(`${filters.exam}_`)) continue;
    if (filters.subject && !paper.includes(`_${filters.subject}_`)) continue;
    qs.forEach((q, index) => {
      const id = `${paper}-${index}`;
      if (have.has(id)) return;
      jobs.push({
        id,
        meta: { kind: "pyq", paper, index },
        // The question text is ours (the stored paper); the model only solves it (spec §6.1).
        request: writerRequest(`p-${id}`, PYQ_SYSTEM, checkerPrompt(q.question, q.options), 8000),
      });
    });
  }
  return jobs;
}

// ---- Anthropic Message Batches ------------------------------------------------------------

function anthropicHeaders() {
  return { "x-api-key": need("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01", "content-type": "application/json" };
}

async function anthropic(pathname, init = {}) {
  const res = await fetch(`${ANTHROPIC}${pathname}`, { ...init, headers: anthropicHeaders() });
  const body = await res.text();
  if (!res.ok) throw new Error(`Batches API ${res.status}: ${body.slice(0, 500)}`);
  return JSON.parse(body);
}

async function submit(kind, jobs) {
  const picked = jobs.slice(0, limit);
  if (!picked.length) {
    console.log(`Nothing to do: every ${kind} item is already in Firestore.`);
    return;
  }
  const est = writerCost(picked.length, EST[kind]);
  const per = kind === "question" ? ` (${picked.length * QUESTIONS_PER_REQUEST} questions)` : "";
  const checked = kind === "question" || kind === "pyq";
  console.log(`\n${picked.length} ${kind} requests${per}${jobs.length > picked.length ? ` of ${jobs.length} left` : ""}.`);
  console.log(`Estimated cost: about ${inr(est)} for writing${!checked ? "" : `, plus about ${inr(checkerCost(kind === "question" ? picked.length * QUESTIONS_PER_REQUEST : picked.length))} for the check step later`}.`);
  await confirm("Submit this batch?");

  const batch = await anthropic("/messages/batches", { method: "POST", body: JSON.stringify({ requests: picked.map((j) => j.request) }) });
  const state = readState();
  state.batches.push({ id: batch.id, kind, submittedAt: new Date().toISOString(), jobs: Object.fromEntries(picked.map((j) => [j.request.custom_id, j.meta])) });
  writeState(state);
  console.log(`Submitted batch ${batch.id}. Waiting for it (usually well under an hour). Ctrl-C is safe — run "resume" later.`);
  await collect(batch.id);
}

async function waitFor(batchId) {
  for (;;) {
    const b = await anthropic(`/messages/batches/${batchId}`);
    const c = b.request_counts || {};
    process.stdout.write(`\r  ${batchId}: ${b.processing_status} · ${c.succeeded || 0} done · ${c.processing || 0} running · ${c.errored || 0} errored   `);
    if (b.processing_status === "ended") {
      process.stdout.write("\n");
      return b;
    }
    await sleep(30000);
  }
}

async function collect(batchId) {
  const state = readState();
  const entry = state.batches.find((b) => b.id === batchId);
  if (!entry) throw new Error(`Batch ${batchId} isn't in ${STATE_FILE}.`);
  const b = await waitFor(batchId);
  const rawFile = path.join(STATE_DIR, `${batchId}.jsonl`);
  if (!fs.existsSync(rawFile)) {
    const res = await fetch(b.results_url, { headers: anthropicHeaders() });
    if (!res.ok) throw new Error(`Couldn't download results: ${res.status}`);
    fs.writeFileSync(rawFile, await res.text());
  }

  const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
  const items = [];
  let failed = 0, rejected = 0;
  const now = Date.now();
  for (const line of fs.readFileSync(rawFile, "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(line);
    const meta = entry.jobs[r.custom_id];
    if (!meta) continue;
    if (r.result?.type !== "succeeded") {
      failed++;
      continue;
    }
    const msg = r.result.message;
    const u = msg.usage || {};
    tokens.in += u.input_tokens || 0;
    tokens.out += u.output_tokens || 0;
    tokens.cacheRead += u.cache_read_input_tokens || 0;
    tokens.cacheWrite += u.cache_creation_input_tokens || 0;
    const text = (msg.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");

    if (meta.kind === "question") {
      const qs = parseJsonArray(text).map(cleanQuestion).filter(Boolean).slice(0, QUESTIONS_PER_REQUEST);
      rejected += QUESTIONS_PER_REQUEST - qs.length;
      qs.forEach((q, i) => {
        items.push({
          collection: "questionBank",
          id: `${meta.slot}-${String(i + 1).padStart(2, "0")}`,
          data: { ...q, exam: meta.exam, subject: meta.subject, puc: meta.puc, chapter: meta.chapter, chKey: meta.chKey, difficulty: meta.difficulty, slot: meta.slot, status: STATUS.UNCHECKED, source: "batch", createdAt: now },
        });
      });
    } else if (meta.kind === "topic") {
      const c = cleanTopicChapter(parseJsonObject(text));
      if (!c) {
        rejected++;
        continue;
      }
      // Topics have no single answer to cross-check, so they go straight to verified; spot-check them in the admin page.
      items.push({ collection: "importantTopics", id: r.custom_id, data: { ...c, exam: meta.exam, subject: meta.subject, puc: meta.puc, chapter: meta.chapter, chKey: meta.chKey, status: STATUS.VERIFIED, source: "batch", createdAt: now } });
    } else if (meta.kind === "lecture") {
      const lec = cleanLecture(text);
      if (!lec.ok) {
        rejected++;
        continue;
      }
      const { kind: _k, ...info } = meta;
      items.push({ collection: "lectureLibrary", id: meta.code, data: { ...info, script: lec.script, words: lec.words, source: "batch", createdAt: now } });
    } else if (meta.kind === "pyq") {
      const o = parseJsonObject(text);
      const answerIndex = LETTERS.indexOf(String(o?.answer || "").trim().toUpperCase().slice(0, 1));
      const solution = String(o?.solution || "").trim().slice(0, 4000);
      const q = STORED_PYQ_PAPERS[meta.paper]?.[meta.index];
      if (!q || !solution || answerIndex < 0) {
        rejected++;
        continue;
      }
      items.push({
        collection: "pyqSolutions",
        id: `${meta.paper}-${meta.index}`,
        data: { paper: meta.paper, index: meta.index, question: q.question, options: q.options, correctIndex: q.correctIndex, answerIndex, solution, status: STATUS.UNCHECKED, source: "batch", createdAt: now },
      });
    }
  }

  console.log(`Writing ${items.length} items to Firestore…`);
  await writeChunked(adminDb, FieldValue, items, { onChunk: (n, total) => process.stdout.write(`\r  ${n}/${total}   `) });
  // Which topics have a lecture, one doc per subject (the AI Lecture page reads it).
  const lectureCodes = {};
  for (const it of items) if (it.collection === "lectureLibrary") (lectureCodes[it.data.subject] = lectureCodes[it.data.subject] || []).push(it.id);
  for (const [subject, codes] of Object.entries(lectureCodes)) {
    await adminDb.collection("lectureIndex").doc(subject).set({ codes: FieldValue.arrayUnion(...codes), updatedAt: Date.now() }, { merge: true });
  }
  process.stdout.write("\n");
  const cost = await recordCost(adminDb, (n) => FieldValue.increment(n), { uid: null, plan: "bank", route: "contentBank", model: WRITER_PRICE, tokens });
  console.log(`Done: ${items.length} written · ${failed} requests failed · ${rejected} items didn't parse (re-run the same command to redo those). Actual cost ${inr(cost.inr)}.`);

  state.batches = readState().batches.filter((x) => x.id !== batchId);
  writeState(state);
  if (entry.kind === "question" || entry.kind === "pyq") console.log(`Next: node scripts/build-content-bank.js check`);
}

// ---- second-model check ------------------------------------------------------------------

async function deepseek(question, options) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(DEEPSEEK, {
      method: "POST",
      headers: { Authorization: `Bearer ${need("DEEPSEEK_API_KEY")}`, "Content-Type": "application/json" },
      // Only the question and its options — never anything about a student (spec §1).
      body: JSON.stringify({ model: CHECKER, max_tokens: 8000, messages: [{ role: "system", content: CHECK_SYSTEM }, { role: "user", content: checkerPrompt(question, options) }] }),
    });
    if (res.status === 429 || res.status >= 500) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(`Checker ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
    const u = body.usage || {};
    return {
      answer: parseAnswerLetter(body.choices?.[0]?.message?.content),
      tokens: { in: u.prompt_cache_miss_tokens ?? u.prompt_tokens ?? 0, cacheRead: u.prompt_cache_hit_tokens || 0, out: u.completion_tokens || 0 },
    };
  }
  return { answer: null, tokens: { in: 0, out: 0, cacheRead: 0 } };
}

async function check() {
  need("DEEPSEEK_API_KEY");
  const todo = [];
  for (const collection of ["questionBank", "pyqSolutions"]) {
    const snap = await adminDb.collection(collection).where("status", "==", STATUS.UNCHECKED).get();
    for (const d of snap.docs) todo.push({ collection, id: d.id, data: d.data() });
  }
  const picked = todo.slice(0, limit);
  if (!picked.length) {
    console.log("Nothing unchecked.");
    return;
  }
  console.log(`\n${picked.length} items to check${todo.length > picked.length ? ` of ${todo.length}` : ""}. Estimated cost: about ${inr(checkerCost(picked.length))} off-peak.`);
  if (checkerPeak()) console.log("It's peak time for the checker right now: prices are double. Off-peak is outside 06:30–09:30 and 11:30–15:30 IST on weekdays.");
  await confirm("Run the check?");

  const tokens = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 };
  let done = 0, verified = 0, flagged = 0;
  const pending = [];
  const flush = async () => {
    const items = pending.splice(0);
    if (items.length) await writeChunked(adminDb, FieldValue, items);
  };
  const queue = [...picked];
  async function worker() {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const { data } = item;
      let r;
      try {
        r = await deepseek(data.question, data.options);
      } catch (e) {
        console.error(`\n  ${item.id}: ${e.message}`);
        continue; // stays unchecked; the next run retries it
      }
      for (const k of ["in", "out", "cacheRead"]) tokens[k] += r.tokens[k] || 0;
      const status = item.collection === "pyqSolutions" ? checkedStatus(data.answerIndex, r.answer, data.correctIndex) : checkedStatus(data.correctIndex, r.answer);
      if (status === STATUS.VERIFIED) verified++;
      else flagged++;
      pending.push({ collection: item.collection, id: item.id, data: { ...data, status, check: { answer: r.answer, at: Date.now() } } });
      done++;
      process.stdout.write(`\r  ${done}/${picked.length} · ${verified} verified · ${flagged} need review   `);
      if (pending.length >= 50) await flush();
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  await flush();
  process.stdout.write("\n");
  const cost = await recordCost(adminDb, (n) => FieldValue.increment(n), { uid: null, plan: "bank", route: "contentCheck", model: CHECKER, tokens });
  console.log(`Done: ${verified} verified, ${flagged} need review (admin → Content bank). Actual cost ${inr(cost.inr)}.`);
}

// ---- plan --------------------------------------------------------------------------------

async function plan() {
  const [q, t, p, l] = await Promise.all([questionJobs(), topicJobs(), pyqJobs(), lectureJobs()]);
  const unchecked = (await Promise.all(["questionBank", "pyqSolutions"].map((c) => adminDb.collection(c).where("status", "==", STATUS.UNCHECKED).count().get()))).reduce((a, s) => a + s.data().count, 0);
  const rows = [
    ["questions", `${q.length} requests (${q.length * QUESTIONS_PER_REQUEST} MCQs)`, writerCost(q.length, EST.question)],
    ["topics", `${t.length} chapters`, writerCost(t.length, EST.topic)],
    ["pyq", `${p.length} solutions`, writerCost(p.length, EST.pyq)],
    ["lectures", `${l.length} topics without a video (optional)`, writerCost(l.length, EST.lecture)],
    ["check", `${unchecked} unchecked now + ${q.length * QUESTIONS_PER_REQUEST + p.length} from the above`, checkerCost(unchecked + q.length * QUESTIONS_PER_REQUEST + p.length)],
  ];
  console.log(`\nStill to do${filters.exam || filters.subject ? ` (${[filters.exam, filters.subject].filter(Boolean).join(", ")})` : ""}:`);
  for (const [k, what, cost] of rows) console.log(`  ${k.padEnd(10)} ${what.padEnd(48)} ≈ ${inr(cost)}`);
  console.log(`  ${"total".padEnd(10)} ${"".padEnd(48)} ≈ ${inr(rows.reduce((a, r) => a + r[2], 0))}`);
  const state = readState();
  if (state.batches.length) console.log(`\n${state.batches.length} batch(es) still to collect — run "resume".`);
  console.log(`\nEstimates assume ~${EST.question.out} output tokens per question request. Try "questions --limit 3" first and compare the actual cost it prints.`);
}

// ---- main --------------------------------------------------------------------------------

const COMMANDS = {
  plan,
  questions: async () => submit("question", await questionJobs()),
  topics: async () => submit("topic", await topicJobs()),
  pyq: async () => submit("pyq", await pyqJobs()),
  lectures: async () => submit("lecture", await lectureJobs()),
  check,
  async resume() {
    const { batches } = readState();
    if (!batches.length) return console.log("No batches waiting.");
    for (const b of batches) await collect(b.id);
  },
};

if (!Object.hasOwn(COMMANDS, cmd || "")) {
  console.log(fs.readFileSync(new URL(import.meta.url)).toString().split("\n").slice(1, 13).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(cmd ? 1 : 0);
}
await COMMANDS[cmd]();
process.exit(0);
