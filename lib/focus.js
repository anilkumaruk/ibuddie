// Focus mode for class students (api/_routes/college.js, src/focus/). Pure helpers, no
// Firestore, also imported by the browser.
//
// A web app can't stop a phone from opening other apps. What it can do is notice when the
// student leaves iBuddie during a focus session (switches app, goes home, locks the screen)
// and when they come back. Short glances are only counted; a longer break needs a reason,
// and the teacher sees all of it.
//
//   Study hours: set by the teacher per class, in India time (IST), e.g. Mon–Sat 18:00–20:00.
//   Sessions:    focusSessions/{id} (server-only)
//     { uid, collegeId, classId, name, rollNo, kind: "scheduled"|"self", day: "YYYY-MM-DD",
//       startedAt, plannedEnd, endedAt|null, endReason, lastBeat, awayCount, awayMs, events: [] }
//     events: { leftAt, backAt, ms, reason }

export const AWAY_REASON_AFTER_MS = 30 * 1000; // away longer than this → the student must say why
export const BEAT_EVERY_MS = 2 * 60 * 1000; // "still here" ping while the app is open
export const SELF_MINUTES = [25, 45, 60, 90, 120];
export const MAX_EVENTS = 60; // per session, kept on the session doc
export const REASON_MIN = 5;
export const REASON_MAX = 200;
export const MAX_HOURS_MIN = 6 * 60; // longest study-hours window a teacher can set
export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 86400000;

// Date, weekday and minutes-since-midnight in India time.
export function istParts(ms = Date.now()) {
  const d = new Date(ms + IST_OFFSET_MS);
  return {
    day: d.toISOString().slice(0, 10),
    dow: d.getUTCDay(),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
}

// Start of the IST day `ms` falls in, as a timestamp.
function istMidnight(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST_OFFSET_MS;
}

const toMinutes = (hhmm) => {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const fmtHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

// Teacher input → { days: [0–6], start: "HH:MM", end: "HH:MM" }, or null to switch study hours
// off. Throws a message a teacher can read.
export function cleanFocusHours(input) {
  if (input == null || input === false) return null;
  const days = [...new Set((Array.isArray(input.days) ? input.days : []).map(Number))]
    .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    .sort((a, b) => a - b);
  if (days.length === 0) throw new Error("Pick at least one day.");
  const start = toMinutes(input.start);
  const end = toMinutes(input.end);
  if (start == null || end == null) throw new Error("Enter the start and end time.");
  if (end <= start) throw new Error("The end time must be after the start time (same day).");
  if (end - start > MAX_HOURS_MIN) throw new Error("Study hours can be at most 6 hours long.");
  if (end - start < 15) throw new Error("Study hours must be at least 15 minutes.");
  return { days, start: fmtHHMM(start), end: fmtHHMM(end) };
}

// The study-hours window happening right now, as timestamps, or null.
export function scheduledWindow(hours, now = Date.now()) {
  if (!hours) return null;
  const { dow, minutes } = istParts(now);
  const start = toMinutes(hours.start);
  const end = toMinutes(hours.end);
  if (!hours.days?.includes(dow) || minutes < start || minutes >= end) return null;
  const midnight = istMidnight(now);
  return { start: midnight + start * 60000, end: midnight + end * 60000, key: `${istParts(now).day}_${hours.start.replace(":", "")}` };
}

// "Mon–Sat, 6:00 pm – 8:00 pm" for students and teachers.
export function describeHours(hours) {
  if (!hours) return "";
  const d = hours.days;
  let days;
  if (d.length === 7) days = "Every day";
  else if (d.length > 2 && d.every((x, i) => i === 0 || x === d[i - 1] + 1)) days = `${DAY_NAMES[d[0]]}–${DAY_NAMES[d[d.length - 1]]}`;
  else days = d.map((x) => DAY_NAMES[x]).join(", ");
  return `${days}, ${fmt12(hours.start)} – ${fmt12(hours.end)}`;
}
function fmt12(hhmm) {
  const min = toMinutes(hhmm);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

export function cleanReason(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, REASON_MAX);
}

// Checks one "left the app / came back" report from the student's phone against the session.
// Times come from the phone, so they're kept inside the session and never in the future.
// Returns { leftAt, backAt, ms, reason } or throws a message.
export function checkAwayEvent(session, { leftAt, backAt, reason }, now = Date.now()) {
  const start = session.startedAt;
  const stop = Math.min(session.endedAt || Infinity, session.plannedEnd);
  let l = Math.round(Number(leftAt));
  let b = Math.round(Number(backAt));
  if (!Number.isFinite(l) || !Number.isFinite(b)) throw new Error("Bad times.");
  if (b > now + 60000) throw new Error("Bad times.");
  l = Math.max(l, start);
  b = Math.min(b, now, stop);
  if (b <= l) return null; // nothing inside the session
  const ms = b - l;
  const why = cleanReason(reason);
  if (ms > AWAY_REASON_AFTER_MS && why.length < REASON_MIN) throw new Error("Tell your teacher why you left (a few words).");
  return { leftAt: l, backAt: b, ms, reason: ms > AWAY_REASON_AFTER_MS ? why : "" };
}

// What the teacher sees for one session.
//   status: "focusing" | "done" | "ended-early" | "closed" (app closed and never came back)
export function summarizeSession(s, now = Date.now()) {
  const finishedAt = s.endedAt || (now >= s.plannedEnd ? s.plannedEnd : null);
  let status;
  let closedGapMs = 0;
  if (s.endedAt && s.endedAt < s.plannedEnd - 60000) status = "ended-early";
  else if (finishedAt) status = "done";
  else status = "focusing";
  // No "still here" ping for a while and it never ended: the app was closed.
  const lastSeen = Math.max(s.lastBeat || 0, s.startedAt);
  const silentFor = Math.min(now, s.endedAt || s.plannedEnd) - lastSeen;
  if (!s.endedAt && silentFor > BEAT_EVERY_MS * 2.5) {
    closedGapMs = silentFor;
    if (now >= s.plannedEnd) status = "closed";
  }
  const until = Math.min(now, s.endedAt || s.plannedEnd);
  const awayMs = (s.awayMs || 0) + closedGapMs;
  const focusMs = Math.max(0, until - s.startedAt - awayMs);
  return {
    id: s.id, uid: s.uid, kind: s.kind, day: s.day, status,
    startedAt: s.startedAt, plannedEnd: s.plannedEnd, endedAt: s.endedAt || null, endReason: s.endReason || "",
    focusMs, awayMs, awayCount: (s.awayCount || 0) + (closedGapMs ? 1 : 0), appClosed: closedGapMs > 0,
    events: (s.events || []).map(({ leftAt, backAt, ms, reason }) => ({ leftAt, backAt, ms, reason })),
  };
}

export const fmtDuration = (ms) => {
  const min = Math.round(ms / 60000);
  if (min < 1) return `${Math.max(0, Math.round(ms / 1000))}s`;
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
};

export const todayIST = (now = Date.now()) => istParts(now).day;
export const shiftDay = (day, deltaDays) => new Date(Date.parse(`${day}T00:00:00Z`) + deltaDays * DAY_MS).toISOString().slice(0, 10);
