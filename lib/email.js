// Email through Resend (https://resend.com): the pure parts — message templates, batching,
// the weekly schedule. No Firebase or node:crypto imports, so Admin can render the same
// announcement preview in the browser and this unit-tests under plain `node --test`.
// Server jobs that read Firestore live in lib/emailJobs.js.
//
// Env (Vercel only): RESEND_API_KEY, EMAIL_FROM (default "iBuddie <hello@ibuddie.in>"),
// EMAIL_UNSUB_SECRET, EMAIL_DAILY_LIMIT (default 100 = Resend's free plan).

export const SITE = "https://ai.ibuddie.in";
// The app icon, already served by the website. PNG because most email apps block SVG.
export const LOGO_URL = `${SITE}/brand/pwa-icon-192.png`;
export const DEFAULT_FROM = "iBuddie <hello@ibuddie.in>";
export const SUBJECT_MAX = 120;
export const BODY_MAX = 4000;
export const EMAIL_AUDIENCES = { all: "All students", free: "Free plan students", paid: "Paid plan students" };
// Kinds a student can turn off (Settings, or the link in the email). Welcome, receipts and
// plan reminders are about their account, so they always go.
export const OPTIONAL_KINDS = ["announcements", "weekly"];

const BRAND = "#6B1230";
const CREAM = "#FDF3DC";
const INK = "#1F1A17";
const MUTED = "#6B625C";

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

export const firstNameOf = (name) => String(name || "").trim().split(/\s+/)[0]?.slice(0, 40) || "there";

export function cleanSubject(s) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  if (!t) throw new Error("Write a subject.");
  if (t.length > SUBJECT_MAX) throw new Error(`Keep the subject under ${SUBJECT_MAX} characters.`);
  return t;
}

export function cleanBody(s) {
  const t = String(s ?? "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!t) throw new Error("Write the message.");
  if (t.length > BODY_MAX) throw new Error(`Keep the message under ${BODY_MAX} characters.`);
  return t;
}

// Plain text → HTML paragraphs; links to http(s) URLs become clickable.
export function textToHtml(text) {
  return String(text)
    .split(/\n{2,}/)
    .map((para) => {
      const html = esc(para).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:' + BRAND + '">$1</a>');
      return `<p style="margin:0 0 14px;line-height:1.6">${html}</p>`;
    })
    .join("");
}

const button = (label, href) =>
  `<p style="margin:22px 0 8px"><a href="${esc(href)}" style="display:inline-block;background:${BRAND};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">${esc(label)}</a></p>`;

// The shared frame. `unsubscribeUrl` adds the footer link (announcements and summaries).
export function layout({ preheader = "", bodyHtml, unsubscribeUrl = "", footerNote = "" }) {
  const unsub = unsubscribeUrl
    ? `<br><a href="${esc(unsubscribeUrl)}" style="color:${MUTED}">Unsubscribe</a> from these emails, or change them in Settings → Notifications.`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:${CREAM};font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:${INK}">
<span style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:${BRAND};padding:14px 24px"><a href="${SITE}" style="text-decoration:none;color:#fff"><table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:10px"><img src="${LOGO_URL}" width="40" height="40" alt="iBuddie" style="display:block;border:0;border-radius:10px"></td>
<td style="color:#fff;font-size:20px;font-weight:800;letter-spacing:.3px">iBuddie</td></tr></table></a></td></tr>
<tr><td style="padding:24px;font-size:15px">${bodyHtml}</td></tr>
<tr><td style="padding:16px 24px 22px;border-top:1px solid #EEE;font-size:12px;color:${MUTED};line-height:1.5">
${footerNote ? esc(footerNote) + "<br>" : ""}iBuddie · AI study buddy for PUC, KCET and NEET · <a href="${SITE}" style="color:${MUTED}">ai.ibuddie.in</a>${unsub}
</td></tr></table></td></tr></table></body></html>`;
}

// Plain-text twin of each email (better delivery, and readable anywhere).
const textFooter = (unsubscribeUrl) =>
  `\n\n—\niBuddie · ${SITE}${unsubscribeUrl ? `\nUnsubscribe: ${unsubscribeUrl}` : ""}`;

export function welcomeEmail({ name }) {
  const n = firstNameOf(name);
  const subject = "Welcome to iBuddie 🎉";
  const lines = [
    `Hi ${n},`,
    "Welcome to iBuddie — your study buddy for PUC, KCET and NEET.",
    "Here's how to get going:\n• Ask any doubt (type it or snap a photo) and get a step-by-step answer\n• Watch AI Lecture lessons chapter by chapter\n• Take a mock test and see where you stand",
    "Ask your first doubt today — it takes a minute.",
  ];
  return {
    subject,
    html: layout({ preheader: "Ask your first doubt in a minute.", bodyHtml: textToHtml(lines.join("\n\n")) + button("Open iBuddie", SITE) }),
    text: lines.join("\n\n") + `\n\nOpen iBuddie: ${SITE}` + textFooter(""),
  };
}

export function weeklyEmail({ name, week, doubts, totalDoubts, tests, avgPct, streak, unsubscribeUrl }) {
  const n = firstNameOf(name);
  const quiet = !doubts && !tests;
  const subject = quiet ? `${n}, your study week (${week})` : `Your iBuddie week: ${doubts ?? totalDoubts} doubts, ${tests} tests`;
  const rows = [
    ["📚 Doubts asked", doubts == null ? `${totalDoubts} so far` : String(doubts)],
    ["📝 Mock tests", String(tests)],
    ["🎯 Average score", tests > 0 && Number.isFinite(avgPct) ? `${Math.round(avgPct)}%` : "—"],
    ["🔥 Study streak", `${streak} day${streak === 1 ? "" : "s"}`],
  ];
  const intro = quiet
    ? `Hi ${n}, it was a quiet week. Even 15 minutes a day adds up — pick one chapter and ask iBuddie about it today.`
    : `Hi ${n}, here's your week on iBuddie (${week}). Keep it going!`;
  const table = `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:4px 0 6px">${rows
    .map(([k, v]) => `<tr><td style="padding:9px 0;border-bottom:1px solid #F0E9E0">${esc(k)}</td><td style="padding:9px 0;border-bottom:1px solid #F0E9E0;text-align:right;font-weight:700">${esc(v)}</td></tr>`)
    .join("")}</table>`;
  return {
    subject,
    html: layout({ preheader: intro, bodyHtml: textToHtml(intro) + table + button(quiet ? "Ask a doubt now" : "Keep studying", SITE), unsubscribeUrl }),
    text: `${intro}\n\n${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nOpen iBuddie: ${SITE}` + textFooter(unsubscribeUrl),
  };
}

export function announcementEmail({ subject, text, unsubscribeUrl = "" }) {
  const s = cleanSubject(subject);
  const body = cleanBody(text);
  return {
    subject: s,
    html: layout({ preheader: body.slice(0, 120), bodyHtml: textToHtml(body) + button("Open iBuddie", SITE), unsubscribeUrl }),
    text: body + `\n\nOpen iBuddie: ${SITE}` + textFooter(unsubscribeUrl),
  };
}

const longDate = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

export function receiptEmail({ name, planName, until, renews }) {
  const n = firstNameOf(name);
  const subject = `Your iBuddie ${planName} plan is active`;
  const lines = [
    `Hi ${n},`,
    `Thanks! Your payment went through and your ${planName} plan is active until ${longDate(until)}.`,
    renews ? "It renews automatically each month through your UPI AutoPay. You can cancel auto-renewal any time in Settings → Billing." : "",
    "Razorpay emails you the official payment receipt separately.",
  ].filter(Boolean);
  return {
    subject,
    html: layout({ preheader: `Active until ${longDate(until)}.`, bodyHtml: textToHtml(lines.join("\n\n")) + button("Start studying", SITE), footerNote: "You're getting this because you bought a plan on iBuddie." }),
    text: lines.join("\n\n") + `\n\nOpen iBuddie: ${SITE}` + textFooter(""),
  };
}

export function planEndingEmail({ name, planName, until }) {
  const n = firstNameOf(name);
  const subject = `Your iBuddie ${planName} plan ends on ${longDate(until)}`;
  const lines = [
    `Hi ${n},`,
    `Your ${planName} plan ends on ${longDate(until)}. After that you're back on the Free plan.`,
    "To keep your extra doubts, lessons and mock tests, renew from Settings → Billing on ai.ibuddie.in.",
  ];
  return {
    subject,
    html: layout({ preheader: `Ends on ${longDate(until)}.`, bodyHtml: textToHtml(lines.join("\n\n")) + button("Renew my plan", SITE), footerNote: "You're getting this because you have a plan on iBuddie." }),
    text: lines.join("\n\n") + `\n\nRenew: ${SITE}` + textFooter(""),
  };
}

// Statuses that mean the plan renews by itself (no "ends soon" reminder needed).
const RENEWING = new Set(["active", "activated", "authenticated", "created", "subscription.activated", "subscription.charged"]);
export const willRenew = (status) => RENEWING.has(String(status || ""));

// Most recent Sunday 00:00 IST. A student is due a weekly summary once per such week; the
// daily job sends from Sunday and carries on later in the week if the daily limit was hit.
export function weekStartIST(now = Date.now()) {
  const IST = 5.5 * 3600000;
  const d = new Date(now + IST);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return midnight - d.getUTCDay() * 86400000 - IST;
}

export function weekLabelIST(now = Date.now()) {
  const fmt = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const start = weekStartIST(now);
  const [d1, m1] = fmt(start - 7 * 86400000).split(" "); // last Sunday…
  const [d2, m2] = fmt(start - 1).split(" "); // …to Saturday night
  return m1 === m2 ? `${d1}–${d2} ${m2}` : `${d1} ${m1} – ${d2} ${m2}`;
}

export const dayKeyIST = (now = Date.now()) => new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);

// Send through Resend's batch endpoint (≤100 per call). messages: [{ to, subject, html, text,
// headers? }]. Resolves to { sent, failed, firstError, results } — never throws. results[i] is
// { id } (Resend's email id) or { error } for messages[i].
export async function sendBatch(messages, { apiKey, from = DEFAULT_FROM, fetchImpl = fetch } = {}) {
  if (!apiKey) return { sent: 0, failed: messages.length, firstError: "RESEND_API_KEY is not set", results: messages.map(() => ({ error: "RESEND_API_KEY is not set" })) };
  let sent = 0;
  let failed = 0;
  let firstError = null;
  const results = [];
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100).map((m) => ({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text, ...(m.headers ? { headers: m.headers } : {}) }));
    try {
      const res = await fetchImpl("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(chunk),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        sent += chunk.length;
        chunk.forEach((_, j) => results.push({ id: data?.data?.[j]?.id || null }));
      } else {
        failed += chunk.length;
        const error = String(data?.message || data?.error || `HTTP ${res.status}`);
        firstError ||= error;
        chunk.forEach(() => results.push({ error }));
      }
    } catch (e) {
      failed += chunk.length;
      firstError ||= e.message || "network error";
      chunk.forEach(() => results.push({ error: e.message || "network error" }));
    }
  }
  return { sent, failed, firstError, results };
}

// ── Sent-email log (Admin → Email) ────────────────────────────────────────────────────────────
export const EMAIL_KINDS = {
  welcome: "Welcome", receipt: "Receipt", reminder: "Plan ending", weekly: "Weekly summary",
  announcement: "Announcement", test: "Test",
};
export const LOG_TEXT_MAX = 5000;
export const LOG_KEEP_DAYS = 180;

// One emailLog document for a message and its send result. Keeps the plain-text version (not
// the HTML) so Admin can read what was sent.
export function logEntry(m, result = {}, now = Date.now()) {
  const to = String(m.to || "").trim();
  return {
    at: now,
    to,
    toLower: to.toLowerCase(),
    uid: m.uid || null,
    kind: m.kind || "other",
    ref: m.ref || null,
    subject: String(m.subject || "").slice(0, 300),
    text: String(m.text || "").slice(0, LOG_TEXT_MAX),
    status: result.error ? "failed" : "sent",
    error: result.error ? String(result.error).slice(0, 300) : null,
    resendId: result.id || null,
  };
}
