import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { isPlatformAdmin, userRow } from "../../lib/admin.js";
import { LESSON_VIDEO_COLLECTION } from "../../lib/lessonVideos.js";

// Shared by api/_routes/admin.js and the action modules beside this file. The folder starts
// with "_", so Vercel doesn't deploy it as functions — it's only imported by the router.

export const SUBJECTS = ["Physics", "Chemistry", "Mathematics", "Biology"];
const MAX_AUTH_PAGES = 20; // 20k accounts — far beyond today's numbers; keeps one call bounded
const USERS_CACHE_MS = 60_000;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function requireAdmin(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!token) throw new HttpError(401, "Sign in first.");
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch {
    throw new HttpError(401, "Your session expired. Sign in again.");
  }
  if (!process.env.ADMIN_EMAILS && decoded.admin !== true) throw new HttpError(403, "ADMIN_EMAILS isn't set on the server, so nobody can use the admin panel yet.");
  if (!isPlatformAdmin(decoded, process.env.ADMIN_EMAILS)) throw new HttpError(403, `${decoded.email || "This account"} isn't an iBuddie admin.`);
  return decoded;
}

// All Firebase Auth users as table rows. Cached briefly per warm instance so switching between
// Overview and Users doesn't re-list.
let usersCache = { at: 0, rows: null };
export async function allUserRows({ fresh = false } = {}) {
  if (!fresh && usersCache.rows && Date.now() - usersCache.at < USERS_CACHE_MS) return usersCache.rows;
  const rows = [];
  let pageToken;
  for (let i = 0; i < MAX_AUTH_PAGES; i++) {
    const page = await adminAuth.listUsers(1000, pageToken);
    rows.push(...page.users.map(userRow));
    pageToken = page.pageToken;
    if (!pageToken) break;
  }
  usersCache = { at: Date.now(), rows };
  return rows;
}

export function forgetUserRows() {
  usersCache = { at: 0, rows: null };
}

export async function catalogLessons() {
  const snaps = await Promise.all(SUBJECTS.map((s) => adminDb.collection(LESSON_VIDEO_COLLECTION).doc(s).get()));
  return snaps.flatMap((snap) => (snap.exists ? snap.data().lessons || [] : []));
}

export async function countWhere(query) {
  const snap = await query.count().get();
  return snap.data().count;
}

export const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);

export function requireId(v, label = "id") {
  const s = str(v, 128);
  if (!s || s.includes("/")) throw new HttpError(400, `${label} is required`);
  return s;
}
