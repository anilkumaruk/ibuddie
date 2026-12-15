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
