// Pure helpers for the iBuddie admin panel (api/_routes/admin.js). No I/O here, so they're unit-tested.

// Platform admins are listed in the ADMIN_EMAILS env var (comma-separated). Only a verified
// email counts — Google sign-in always verifies; an unverified email/password account never
// passes even if its address is on the list. A Firebase custom claim `admin: true` also works.
export function isPlatformAdmin(decodedToken, adminEmailsEnv = "") {
  if (!decodedToken) return false;
  if (decodedToken.admin === true) return true;
  const email = String(decodedToken.email || "").toLowerCase();
  if (!email || decodedToken.email_verified !== true) return false;
  const allowed = String(adminEmailsEnv).split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(email);
}

const DAY = 86400000;

// How someone signed in, from a Firebase Auth user record.
export function signInMethod(user) {
  const ids = (user.providerData || []).map((p) => p.providerId);
  if (ids.includes("google.com")) return "Google";
  if (ids.includes("phone") || (user.phoneNumber && !user.email)) return "Phone";
  if (ids.includes("password")) return "Email";
  return ids.length ? ids[0] : "Guest";
}

const ts = (s) => (s ? Date.parse(s) || null : null);

// One row of the Users table, from a Firebase Auth user record (admin.auth().listUsers()).
export function userRow(user) {
  return {
    uid: user.uid,
    name: user.displayName || "",
    email: user.email || "",
    phone: user.phoneNumber || "",
    method: signInMethod(user),
    createdAt: ts(user.metadata?.creationTime),
    lastSeenAt: ts(user.metadata?.lastRefreshTime) || ts(user.metadata?.lastSignInTime),
    disabled: Boolean(user.disabled),
  };
}

// Overview numbers from all user rows. Guests (anonymous sessions) are counted separately so
// "students" means people who actually signed in.
export function summarizeUsers(rows, now = Date.now(), days = 14) {
  const real = rows.filter((r) => r.method !== "Guest");
  const since = (t, n) => t && now - t <= n * DAY;
  const byMethod = {};
  for (const r of real) byMethod[r.method] = (byMethod[r.method] || 0) + 1;

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const signups = [];
  for (let i = days - 1; i >= 0; i--) {
    const start = today.getTime() - i * DAY;
    signups.push({ day: start, count: real.filter((r) => r.createdAt >= start && r.createdAt < start + DAY).length });
  }

  return {
    students: real.length,
    guests: rows.length - real.length,
    new7d: real.filter((r) => since(r.createdAt, 7)).length,
    new30d: real.filter((r) => since(r.createdAt, 30)).length,
    active1d: real.filter((r) => since(r.lastSeenAt, 1)).length,
    active7d: real.filter((r) => since(r.lastSeenAt, 7)).length,
    byMethod,
    signups,
  };
}

// Search box filter for the Users table: matches name, email, phone or uid.
export function filterUsers(rows, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return rows;
  const digits = q.replace(/\D/g, "");
  return rows.filter((r) =>
    r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q) || r.uid.toLowerCase() === q ||
    (digits.length >= 4 && r.phone.replace(/\D/g, "").includes(digits)));
}

// Totals for the video library from the four subject catalog docs' lessons.
export function summarizeVideos(lessons, totalTopics) {
  let bytes = 0;
  let seconds = 0;
  let portrait = 0;
  const bySubject = {};
  for (const l of lessons) {
    for (const v of Object.values(l.variants || {})) bytes += v.bytes || 0;
    seconds += l.durationSec || 0;
    if (l.variants?.portrait) portrait += 1;
    bySubject[l.subject] = (bySubject[l.subject] || 0) + 1;
  }
  return { lessons: lessons.length, totalTopics, withPortrait: portrait, bytes, seconds, bySubject };
}
