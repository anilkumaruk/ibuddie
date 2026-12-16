// WhatsApp messages through Meta's WhatsApp Cloud API: the pure rules (phone numbers, message
// text, template parameters) plus one send call. No Firebase imports, so it unit-tests under
// plain `node --test`; the server-side jobs that read Firestore live in lib/whatsappJobs.js.
//
// Business-started messages must use templates that Meta has approved. Their names are below;
// their exact wording (to submit in WhatsApp Manager) is in docs/whatsapp-templates.md.
// Env: WHATSAPP_TOKEN (permanent access token, Vercel only), WHATSAPP_PHONE_ID (optional —
// defaults to iBuddie's sending number).

export const WHATSAPP_PHONE_ID_DEFAULT = "1519891404542710";
export const GRAPH_VERSION = "v23.0";

export const TEMPLATES = {
  welcome: "ibuddie_welcome", // to a student who turns on WhatsApp updates: {{1}} = first name
  parentWelcome: "ibuddie_parent_welcome", // to a parent added for weekly reports: {{1}} = student's first name
  weekly: "ibuddie_weekly_report", // {{1}} name, {{2}} week, {{3}} doubts, {{4}} tests, {{5}} avg score, {{6}} streak
  announcement: "ibuddie_announcement", // {{1}} = the admin's message
};
export const TEMPLATE_LANG = "en";

// The number iBuddie sends from. Students can save it as a contact so chats show "iBuddie"
// and the logo even before Meta shows the business name, and say hi first (which also helps
// messages get through).
export const SENDER = { e164: "15559362240", display: "+1 555 936 2240", name: "iBuddie", site: "https://ai.ibuddie.in" };
export const SAY_HI_URL = `https://wa.me/${SENDER.e164}?text=${encodeURIComponent("Hi iBuddie")}`;

// A vCard 3.0 contact for the sender. `photoBase64` (PNG, no data: prefix) is optional.
export function contactVCard(photoBase64 = "") {
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:;${SENDER.name};;;`,
    `FN:${SENDER.name}`,
    `ORG:${SENDER.name}`,
    `TEL;TYPE=CELL:+${SENDER.e164}`,
    `URL:${SENDER.site}`,
    "NOTE:iBuddie study updates on WhatsApp",
  ];
  if (photoBase64) {
    // vCard lines fold at 75 characters; continuation lines start with a space.
    const full = `PHOTO;ENCODING=b;TYPE=PNG:${photoBase64}`;
    lines.push(full.slice(0, 75));
    for (let i = 75; i < full.length; i += 74) lines.push(` ${full.slice(i, i + 74)}`);
  }
  lines.push("END:VCARD");
  return lines.join("\r\n") + "\r\n";
}

export const AUDIENCES = ["students", "parents", "both"];
export const ANNOUNCEMENT_MAX = 900;

// "+91 98765 43210", "098765-43210", "9876543210" → "919876543210" (what the API wants).
// Only Indian mobile numbers (10 digits starting 6–9); anything else → null.
export function normalizeIndianPhone(input) {
  let d = String(input ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `91${d}` : null;
}

// "919876543210" → "+91 98765 43210" for showing back to people.
export function displayPhone(e164) {
  const d = String(e164 || "");
  return /^91\d{10}$/.test(d) ? `+91 ${d.slice(2, 7)} ${d.slice(7)}` : "";
}

// Template parameters can't contain new lines, tabs or more than 4 spaces in a row (Meta
// rejects the send), so a multi-line announcement is joined with " · ".
export function cleanParam(text, max = 200) {
  return String(text ?? "")
    .replace(/[\r\n\t]+/g, " · ")
    .replace(/ {2,}/g, " ")
    .replace(/^( · )+|( · )+$/g, "")
    .trim()
    .slice(0, max);
}

export function cleanAnnouncement(text) {
  const t = cleanParam(text, ANNOUNCEMENT_MAX + 1);
  if (!t) throw new Error("Write the message first.");
  if (t.length > ANNOUNCEMENT_MAX) throw new Error(`Keep it under ${ANNOUNCEMENT_MAX} characters.`);
  return t;
}

export const firstName = (name) => cleanParam(String(name || "").trim().split(/\s+/)[0] || "there", 40) || "there";

// "8–14 Dec" for the week ending on `now` (IST).
export function weekLabel(now = Date.now()) {
  const fmt = (ms) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const [d1, m1] = fmt(now - 6 * 86400000).split(" ");
  const [d2, m2] = fmt(now).split(" ");
  return m1 === m2 ? `${d1}–${d2} ${m2}` : `${d1} ${m1} – ${d2} ${m2}`;
}

// The weekly report's six template values, from a student's week.
export function weeklyParams({ name, doubts, tests, avgPct, streak }, now = Date.now()) {
  return [
    firstName(name),
    weekLabel(now),
    String(Math.max(0, doubts | 0)),
    String(Math.max(0, tests | 0)),
    tests > 0 && Number.isFinite(avgPct) ? `${Math.round(avgPct)}%` : "no tests yet",
    String(Math.max(0, streak | 0)),
  ];
}

// Send one approved template. Resolves to { ok, id } or { ok: false, error } — never throws,
// so one bad number doesn't stop a broadcast.
export async function sendTemplate({ to, template, params = [], token, phoneId = WHATSAPP_PHONE_ID_DEFAULT, fetchImpl = fetch }) {
  if (!token) return { ok: false, error: "WHATSAPP_TOKEN is not set" };
  const body = {
    messaging_product: "whatsapp",
    to,
    type: "template",
    template: {
      name: template,
      language: { code: TEMPLATE_LANG },
      ...(params.length ? { components: [{ type: "body", parameters: params.map((p) => ({ type: "text", text: String(p) })) }] } : {}),
    },
  };
  try {
    const res = await fetchImpl(`https://graph.facebook.com/${GRAPH_VERSION}/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.message || `HTTP ${res.status}` };
    return { ok: true, id: data?.messages?.[0]?.id || null };
  } catch (e) {
    return { ok: false, error: e.message || "network error" };
  }
}

// ── Webhook (delivery status + STOP replies) ────────────────────────────────────────────────
// Meta posts to /api/whatsapp?action=webhook&key=<WHATSAPP_WEBHOOK_SECRET>. The same secret is
// the "verify token" Meta asks for when the callback URL is saved.

// Statuses only move forward (a late "delivered" never overwrites "read"); "failed" always wins.
export const STATUS_RANK = { accepted: 0, sent: 1, delivered: 2, read: 3, failed: 9 };
export const statusMovesForward = (prev, next) => (STATUS_RANK[next] ?? -1) > (STATUS_RANK[prev] ?? -1);

// Plain-English reasons for the failure codes that matter to us.
const ERROR_HELP = {
  131049: "Meta held back this marketing message (limit per person). It usually gets through once the person has messaged iBuddie.",
  131050: "This person has turned off marketing messages from iBuddie.",
  131026: "This number can't get WhatsApp messages (not on WhatsApp, or an old app).",
  131047: "More than 24 hours since the person last replied, so only templates can be sent.",
  131042: "Payment problem on the WhatsApp account. Add funds in Meta Billing.",
  131048: "Meta's spam limit was hit. Slow down and send to fewer people.",
  131056: "Too many messages to this number in a short time.",
  132001: "The template doesn't exist or isn't approved yet.",
  132015: "The template is paused because of low quality.",
  130472: "Meta held this one back as part of a test it runs on marketing messages.",
};
export function explainError(err) {
  if (!err) return "";
  const code = Number(err.code);
  return ERROR_HELP[code] || cleanParam(err.details || err.message || err.title || `Error ${code}`, 200);
}

// Last four digits only, for logs and the Admin page.
export const maskPhone = (e164) => (e164 ? `••••${String(e164).slice(-4)}` : "");

const STOP_WORDS = new Set(["stop", "unsubscribe", "stop all", "stop promotions", "cancel", "opt out", "optout"]);
export const isStopWord = (text) => STOP_WORDS.has(String(text || "").trim().toLowerCase().replace(/[.!]+$/, ""));

// Meta's webhook body → { statuses: [{ id, status, at, error }], inbound: [{ from, text }] }.
export function parseWebhook(body) {
  const statuses = [];
  const inbound = [];
  for (const entry of body?.entry || []) {
    for (const change of entry?.changes || []) {
      const v = change?.value || {};
      for (const s of v.statuses || []) {
        if (!s?.id || !s?.status) continue;
        const e = s.errors?.[0];
        statuses.push({
          id: String(s.id),
          status: String(s.status),
          at: Number(s.timestamp) * 1000 || Date.now(),
          error: e ? { code: Number(e.code) || null, title: String(e.title || ""), details: String(e.error_data?.details || e.message || "") } : null,
        });
      }
      for (const m of v.messages || []) {
        if (!m?.from) continue;
        const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "";
        inbound.push({ from: String(m.from), text: String(text) });
      }
    }
  }
  return { statuses, inbound };
}
