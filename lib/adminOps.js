// Pure helpers behind the admin panel's operations pages (users, colleges, content, video
// stats, payments, AI costs, notices, feedback). No Firebase or network imports, so they run
// under plain `node --test` (adminOps.test.js) and can be shared with the browser bundle.

export const DAY = 86400000;
const IST_OFFSET = 5.5 * 3600000;

// ---- dates (India time — "today" for the team is the IST calendar day) ------------------

export function istDateKey(ms = Date.now()) {
  return new Date(ms + IST_OFFSET).toISOString().slice(0, 10);
}

export function istMonthKey(ms = Date.now()) {
  return istDateKey(ms).slice(0, 7);
}

// The last `days` IST date keys, oldest first, ending today.
export function lastDateKeys(days, now = Date.now()) {
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(istDateKey(now - i * DAY));
  return keys;
}

// ---- CSV ------------------------------------------------------------------------------

// Quotes every cell, and defuses spreadsheet formulas: a cell starting with = + - @ would run
// as a formula when the file is opened in Excel/Sheets, and names/emails come from students.
export function csvCell(value) {
  let s = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(rows, columns) {
  const head = columns.map((c) => csvCell(c.label)).join(",");
  const body = rows.map((r) => columns.map((c) => csvCell(typeof c.value === "function" ? c.value(r) : r[c.key])).join(","));
  return [head, ...body].join("\r\n");
}

const isoDate = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");

export const USER_CSV_COLUMNS = [
  { label: "User ID", key: "uid" },
  { label: "Name", key: "name" },
  { label: "Email", key: "email" },
  { label: "Phone", key: "phone" },
  { label: "Signs in with", key: "method" },
  { label: "Joined", value: (r) => isoDate(r.createdAt) },
  { label: "Last seen", value: (r) => isoDate(r.lastSeenAt) },
  { label: "Account", value: (r) => (r.disabled ? "Disabled" : "Active") },
];

// ---- Pro access granted by the team ---------------------------------------------------

export const PRO_TIERS = ["haiku", "sonnet"];
export const MAX_GRANT_DAYS = 366;

// New subscriptions.{tier} value for a free grant or extension. Extends from the current
// expiry when the student still has access, otherwise from now. Keeps a paid
// subscriptionId so the student's own "cancel auto-renewal" button still works.
export function grantPro(current, days, adminEmail, now = Date.now()) {
  const n = Math.floor(Number(days));
  if (!Number.isFinite(n) || n < 1 || n > MAX_GRANT_DAYS) throw new Error(`days must be 1-${MAX_GRANT_DAYS}`);
  const stillActive = current?.active && Number(current.expiresAt) > now;
  const from = stillActive ? Number(current.expiresAt) : now;
  return {
    active: true,
    expiresAt: from + n * DAY,
    subscriptionId: current?.subscriptionId || null,
    status: current?.subscriptionId && stillActive ? current.status || "active" : "admin_grant",
    grantedBy: adminEmail || "admin",
    grantedAt: now,
  };
}

export function revokePro(current, adminEmail, now = Date.now()) {
  return { active: false, expiresAt: 0, subscriptionId: current?.subscriptionId || null, status: "admin_revoked", grantedBy: adminEmail || "admin", grantedAt: now };
}

// ---- colleges -------------------------------------------------------------------------

export const COLLEGE_STATUSES = ["pending", "approved", "suspended"];

// Colleges created before approvals existed have no status: they stay approved.
export function collegeStatus(college) {
  return COLLEGE_STATUSES.includes(college?.status) ? college.status : "approved";
}

// Message shown when someone tries to join, or staff try to change things, at a college
// that isn't approved. null = allowed.
export function collegeBlockReason(college, forStaff = false) {
  const status = collegeStatus(college);
  if (status === "pending") {
    return forStaff
      ? null // staff may set up classes while they wait
      : "This college is still waiting for iBuddie to approve it. Try again once your college tells you it's live.";
  }
  if (status === "suspended") return "This college's iBuddie access is paused. Your college admin can contact iBuddie support.";
  return null;
}

// ---- video stats ----------------------------------------------------------------------

export const VIDEO_EVENTS = ["start", "half", "complete"];

// Per-lesson rows for the Video stats page from videoStats/{subject} docs ({ [code]: counts })
// and the catalog's lessons (so lessons nobody watched still show up with zeros).
export function videoStatRows(statsBySubject, lessons) {
  const counts = {};
  for (const doc of Object.values(statsBySubject || {})) {
    for (const [code, c] of Object.entries(doc || {})) {
      if (c && typeof c === "object") counts[code] = c;
    }
  }
  const codes = new Set([...lessons.map((l) => l.code), ...Object.keys(counts)]);
  const byCode = Object.fromEntries(lessons.map((l) => [l.code, l]));
  return [...codes].map((code) => {
    const c = counts[code] || {};
    const starts = Number(c.start) || 0;
    const half = Math.min(Number(c.half) || 0, starts);
    const complete = Math.min(Number(c.complete) || 0, starts);
    return {
      code,
      subject: byCode[code]?.subject || null,
      durationSec: byCode[code]?.durationSec || null,
      uploaded: Boolean(byCode[code]),
      views: starts,
      halfway: half,
      completed: complete,
      completionRate: starts ? complete / starts : null,
      halfRate: starts ? half / starts : null,
      lastViewAt: Number(c.lastAt) || null,
    };
  }).sort((a, b) => b.views - a.views || a.code.localeCompare(b.code));
}

export function videoStatTotals(rows) {
  const views = rows.reduce((s, r) => s + r.views, 0);
  const completed = rows.reduce((s, r) => s + r.completed, 0);
  return { views, completed, completionRate: views ? completed / views : null, watched: rows.filter((r) => r.views > 0).length };
}

// ---- AI costs -------------------------------------------------------------------------

// USD per million tokens. Claude rates are Anthropic's list prices (Haiku 4.5 $1/$5,
// Sonnet 5 $2/$10); Gemini is an estimate. All editable on the AI costs page, since prices
// change — the stored values in adminConfig/ai win over these.
export const DEFAULT_AI_PRICES = {
  haiku: { label: "Claude Haiku 4.5", in: 1, out: 5 },
  sonnet: { label: "Claude Sonnet 5", in: 2, out: 10 },
  gemini: { label: "Gemini 2.0 Flash", in: 0.1, out: 0.4 },
  ibuddie: { label: "iBuddie (self-hosted)", in: 0, out: 0 },
  lecture: { label: "AI Lecture scripts (Sonnet 5)", in: 2, out: 10 },
};
export const USAGE_MODELS = Object.keys(DEFAULT_AI_PRICES);
export const DEFAULT_AI_ALERTS = { dailyUsd: 5, monthlyUsd: 100 };
export const USD_TO_INR = 85; // display only

export function usageModel(model) {
  return USAGE_MODELS.includes(model) ? model : "gemini";
}

export function mergePrices(stored) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_AI_PRICES)) {
    const s = stored?.[k] || {};
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
    out[k] = { label: def.label, in: num(s.in, def.in), out: num(s.out, def.out) };
  }
  return out;
}

export function cleanAlerts(a) {
  const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v) * 100) / 100 : d);
  return { dailyUsd: num(a?.dailyUsd, DEFAULT_AI_ALERTS.dailyUsd), monthlyUsd: num(a?.monthlyUsd, DEFAULT_AI_ALERTS.monthlyUsd) };
}

export function costUsd(models, prices) {
  let total = 0;
  for (const [k, m] of Object.entries(models || {})) {
    const p = prices[k] || prices.gemini;
    total += ((Number(m?.in) || 0) * p.in + (Number(m?.out) || 0) * p.out) / 1e6;
  }
  return total;
}

// Days + totals + alert state for the AI costs page. `docs` maps date key → usageDaily doc.
export function summarizeUsage(docs, dateKeys, prices, alerts, now = Date.now()) {
  const days = dateKeys.map((date) => {
    const d = docs[date] || {};
    const models = d.models || {};
    const byModel = {};
    for (const k of USAGE_MODELS) {
      const m = models[k] || {};
      byModel[k] = { q: Number(m.q) || 0, in: Number(m.in) || 0, out: Number(m.out) || 0, usd: costUsd({ [k]: m }, prices) };
    }
    return { date, questions: Number(d.questions) || 0, guests: Number(d.guests) || 0, usd: costUsd(models, prices), byModel };
  });
  const today = istDateKey(now);
  const month = istMonthKey(now);
  const todayRow = days.find((d) => d.date === today) || { questions: 0, usd: 0 };
  const monthRows = days.filter((d) => d.date.startsWith(month));
  const monthUsd = monthRows.reduce((s, d) => s + d.usd, 0);
  const monthQuestions = monthRows.reduce((s, d) => s + d.questions, 0);
  const alertList = [];
  if (alerts.dailyUsd > 0 && todayRow.usd >= alerts.dailyUsd) alertList.push({ kind: "daily", usd: todayRow.usd, limit: alerts.dailyUsd });
  if (alerts.monthlyUsd > 0 && monthUsd >= alerts.monthlyUsd) alertList.push({ kind: "monthly", usd: monthUsd, limit: alerts.monthlyUsd });
  return { days, today: { questions: todayRow.questions, usd: todayRow.usd }, month: { key: month, questions: monthQuestions, usd: monthUsd }, alerts: alertList };
}

// ---- notices --------------------------------------------------------------------------

export const NOTICE_TONES = ["info", "exam", "new", "warning"];
export const NOTICE_AUDIENCES = ["all", "NEET", "JEE", "KCET", "Boards"];

const clean = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function cleanNotice(body) {
  const title = clean(body?.title, 90);
  if (title.length < 3) throw new Error("Give the notice a title.");
  const message = String(body?.body ?? "").trim().slice(0, 500);
  let link = clean(body?.link, 300);
  if (link && !/^https:\/\//i.test(link) && !link.startsWith("/")) throw new Error("Links must start with https:// or /");
  const startsAt = Number(body?.startsAt) || Date.now();
  const endsAt = Number(body?.endsAt) || null;
  if (endsAt && endsAt <= startsAt) throw new Error("The end date must be after the start date.");
  return {
    title,
    body: message,
    link: link || null,
    linkLabel: link ? clean(body?.linkLabel, 30) || "Open" : null,
    tone: NOTICE_TONES.includes(body?.tone) ? body.tone : "info",
    audience: NOTICE_AUDIENCES.includes(body?.audience) ? body.audience : "all",
    startsAt,
    endsAt,
    active: body?.active !== false,
  };
}

// Notices students should see right now, newest first.
export function liveNotices(list, now = Date.now()) {
  return list
    .filter((n) => n.active !== false && (!n.startsAt || n.startsAt <= now) && (!n.endsAt || n.endsAt > now))
    .sort((a, b) => (b.startsAt || 0) - (a.startsAt || 0))
    .slice(0, 10)
    .map(({ id, title, body, link, linkLabel, tone, audience, startsAt, endsAt }) => ({ id, title, body, link, linkLabel, tone, audience, startsAt, endsAt }));
}

export function noticesForExam(list, exam) {
  return list.filter((n) => !n.audience || n.audience === "all" || n.audience === exam);
}

// ---- feedback -------------------------------------------------------------------------

export const FEEDBACK_CATEGORIES = {
  bug: "Something isn't working",
  content: "Wrong answer or content",
  payment: "Payment or Pro",
  account: "Account or sign-in",
  college: "College / class",
  suggestion: "Suggestion",
  other: "Something else",
};
export const FEEDBACK_STATUSES = ["open", "replied", "resolved"];
export const FEEDBACK_PER_DAY = 5;

export function cleanFeedback(body) {
  const message = String(body?.message ?? "").trim().slice(0, 2000);
  if (message.length < 5) throw new Error("Tell us a little more about the problem.");
  return {
    category: Object.hasOwn(FEEDBACK_CATEGORIES, body?.category) ? body.category : "other",
    message,
    page: clean(body?.page, 60) || null,
    userAgent: clean(body?.userAgent, 200) || null,
  };
}

export function cleanReply(text) {
  const t = String(text ?? "").trim().slice(0, 2000);
  if (!t) throw new Error("Write a reply first.");
  return t;
}

// Rate limit state for feedbackLimits/{uid}: { day, count }.
export function feedbackAllowance(state, now = Date.now()) {
  const day = istDateKey(now);
  const count = state?.day === day ? Number(state.count) || 0 : 0;
  return { day, count, allowed: count < FEEDBACK_PER_DAY };
}

// ---- tricks ---------------------------------------------------------------------------

export const TRICK_SUBJECT_LIST = ["Physics", "Chemistry", "Mathematics", "Biology"];
export const TRICK_EXAMS = ["NEET", "JEE", "KCET", "Boards"];

// Problems with a trick, as a list of messages (empty = OK). Same rules as tricksBank.test.js.
export function trickProblems(t) {
  const p = [];
  if (!t || typeof t !== "object") return ["Not a trick."];
  if (!/^[a-z0-9-]{3,60}$/.test(t.id || "")) p.push("id must be 3-60 lowercase letters, digits or dashes");
  if (!TRICK_SUBJECT_LIST.includes(t.subject)) p.push("pick a subject");
  for (const f of ["chapter", "title", "useWhen", "trap", "saves"]) if (!String(t[f] || "").trim()) p.push(`${f} is empty`);
  if (!Array.isArray(t.steps) || !t.steps.filter((s) => String(s).trim()).length) p.push("add at least one step");
  for (const f of ["question", "slow", "fast", "answer"]) if (!String(t.example?.[f] || "").trim()) p.push(`example ${f} is empty`);
  const opts = t.practice?.options;
  if (!String(t.practice?.question || "").trim()) p.push("practice question is empty");
  if (!Array.isArray(opts) || opts.length !== 4 || opts.some((o) => !String(o).trim())) p.push("practice needs 4 options");
  else if (new Set(opts).size !== 4) p.push("practice options must all differ");
  if (!Number.isInteger(t.practice?.answer) || t.practice.answer < 0 || t.practice.answer > 3) p.push("mark the correct option");
  if (!String(t.practice?.explain || "").trim()) p.push("practice explanation is empty");
  if (!Array.isArray(t.exams) || !t.exams.length || t.exams.some((e) => !TRICK_EXAMS.includes(e))) p.push("pick at least one exam");
  if (/\^[^A-Za-z0-9(]/.test(JSON.stringify(t))) p.push("a ^ must be followed by a letter, digit or (");
  return p;
}

// Keeps only the known fields, trimmed — what gets stored.
export function cleanTrick(t) {
  const s = (v, max = 600) => String(v ?? "").trim().slice(0, max);
  return {
    id: s(t.id, 60),
    subject: s(t.subject, 20),
    chapter: s(t.chapter, 80),
    title: s(t.title, 120),
    useWhen: s(t.useWhen),
    steps: (Array.isArray(t.steps) ? t.steps : []).map((x) => s(x)).filter(Boolean).slice(0, 8),
    example: { question: s(t.example?.question), slow: s(t.example?.slow), fast: s(t.example?.fast), answer: s(t.example?.answer, 120) },
    trap: s(t.trap),
    practice: {
      question: s(t.practice?.question),
      options: (Array.isArray(t.practice?.options) ? t.practice.options : []).slice(0, 4).map((x) => s(x, 120)),
      answer: Number(t.practice?.answer),
      explain: s(t.practice?.explain),
    },
    saves: s(t.saves, 60),
    exams: (Array.isArray(t.exams) ? t.exams : []).filter((e) => TRICK_EXAMS.includes(e)),
  };
}

// The built-in bank with the team's edits applied. overrides: { [id]: trick | { deleted: true } }.
// Edited built-ins keep their place; added tricks go at the end.
export function mergeTricks(base, overrides) {
  if (!overrides || typeof overrides !== "object") return base;
  const out = [];
  const seen = new Set();
  for (const t of base) {
    seen.add(t.id);
    const o = overrides[t.id];
    if (o?.deleted) continue;
    out.push(o && !trickProblems(o).length ? o : t);
  }
  for (const [id, o] of Object.entries(overrides)) {
    if (!seen.has(id) && !o?.deleted && !trickProblems(o).length) out.push(o);
  }
  return out;
}

// ---- payments (Razorpay) --------------------------------------------------------------

// Monthly income from Razorpay payment entities (amounts in paise). Captured payments count
// as income; refunds are subtracted in the month the payment was made.
export function monthlyIncome(payments, months = 6, now = Date.now()) {
  const keys = [];
  const d = new Date(now + IST_OFFSET);
  for (let i = months - 1; i >= 0; i--) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    keys.push(m.toISOString().slice(0, 7));
  }
  const rows = Object.fromEntries(keys.map((k) => [k, { month: k, gross: 0, refunded: 0, net: 0, payments: 0, failed: 0 }]));
  for (const p of payments) {
    const row = rows[istMonthKey((Number(p.created_at) || 0) * 1000)];
    if (!row) continue;
    if (p.status === "failed") { row.failed += 1; continue; }
    if (p.status !== "captured" && p.status !== "refunded") continue;
    row.payments += 1;
    row.gross += (Number(p.amount) || 0) / 100;
    row.refunded += (Number(p.amount_refunded) || 0) / 100;
  }
  for (const r of Object.values(rows)) r.net = Math.round((r.gross - r.refunded) * 100) / 100;
  return keys.map((k) => rows[k]);
}

// Razorpay subscription entities → table rows + counts.
export function summarizeSubscriptions(subs, planTiers = {}) {
  const rows = subs.map((s) => ({
    id: s.id,
    tier: s.notes?.tier || planTiers[s.plan_id] || "?",
    uid: s.notes?.uid || null,
    status: s.status,
    paidCount: Number(s.paid_count) || 0,
    createdAt: (Number(s.created_at) || 0) * 1000 || null,
    currentEnd: (Number(s.current_end) || 0) * 1000 || null,
    endedAt: (Number(s.ended_at) || 0) * 1000 || null,
  }));
  const counts = { active: 0, authenticated: 0, pending: 0, halted: 0, cancelled: 0, completed: 0, other: 0 };
  for (const r of rows) counts[Object.hasOwn(counts, r.status) ? r.status : "other"] += 1;
  return {
    rows,
    counts,
    renewals: rows.reduce((s, r) => s + Math.max(0, r.paidCount - 1), 0),
    activeByTier: rows.filter((r) => r.status === "active").reduce((acc, r) => ({ ...acc, [r.tier]: (acc[r.tier] || 0) + 1 }), {}),
  };
}
