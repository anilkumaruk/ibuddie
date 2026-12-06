import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { isPlatformAdmin, userRow, summarizeUsers, filterUsers, summarizeVideos } from "../../lib/admin.js";
import {
  LESSON_VIDEO_COLLECTION, VIDEO_VARIANTS, topicInfo, allTopics, lessonObjectKeys, sortLessons,
  upsertLesson, removeLessonVariant,
} from "../../lib/lessonVideos.js";
import { getPlaybackUrl, presignR2Put, headR2, deleteAudio, r2KeyFromRef } from "../../lib/storage.js";

// iBuddie admin panel (admin.ibuddie.in → /admin/). One function with an `action` field, like
// /api/college. Every call needs a Firebase ID token whose verified email is in ADMIN_EMAILS
// (see lib/admin.js) — the page itself decides nothing.
//
// Video uploads never pass through this function (Vercel caps bodies at 4.5 MB):
//   1. video-upload-urls → presigned R2 PUT URLs for the topic's files
//   2. the browser PUTs the files straight to R2
//   3. video-save → we HEAD the objects to confirm them, then upsert lessonVideos/{subject}
//
// Firestore cost: users come from Firebase Auth (no reads); the video catalog is 4 docs.

const SUBJECTS = ["Physics", "Chemistry", "Mathematics", "Biology"];
const MAX_USERS_LISTED = 200;
const MAX_AUTH_PAGES = 20; // 20k accounts — far beyond today's numbers; keeps one call bounded
const USERS_CACHE_MS = 60_000;
const MAX_VIDEO_BYTES = 2 * 1024 ** 3;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function requireAdmin(req) {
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
async function allUserRows() {
  if (usersCache.rows && Date.now() - usersCache.at < USERS_CACHE_MS) return usersCache.rows;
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

async function catalogLessons() {
  const snaps = await Promise.all(SUBJECTS.map((s) => adminDb.collection(LESSON_VIDEO_COLLECTION).doc(s).get()));
  return snaps.flatMap((snap) => (snap.exists ? snap.data().lessons || [] : []));
}

async function countWhere(query) {
  const snap = await query.count().get();
  return snap.data().count;
}

function requireTopic(code) {
  const info = topicInfo(code);
  if (!info) throw new HttpError(400, `${code || "That code"} isn't in the topic map.`);
  return info;
}

function requireVariant(v) {
  if (!VIDEO_VARIANTS.includes(v)) throw new HttpError(400, "variant must be landscape or portrait");
  return v;
}

const ACTIONS = {
  async me(_body, admin) {
    return { email: admin.email, name: admin.name || "" };
  },

  async overview() {
    const [rows, lessons, haiku, sonnet, colleges] = await Promise.all([
      allUserRows(),
      catalogLessons(),
      countWhere(adminDb.collection("users").where("subscriptions.haiku.active", "==", true)).catch(() => null),
      countWhere(adminDb.collection("users").where("subscriptions.sonnet.active", "==", true)).catch(() => null),
      countWhere(adminDb.collection("colleges")).catch(() => null),
    ]);
    const recent = rows.filter((r) => r.method !== "Guest").sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 8);
    return {
      users: summarizeUsers(rows),
      recent,
      pro: haiku == null && sonnet == null ? null : { haiku: haiku || 0, sonnet: sonnet || 0 },
      colleges,
      videos: summarizeVideos(lessons, allTopics().length),
    };
  },

  async users({ query, includeGuests }) {
    const rows = (await allUserRows()).filter((r) => includeGuests || r.method !== "Guest");
    const matched = filterUsers(rows, query).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { total: rows.length, matched: matched.length, users: matched.slice(0, MAX_USERS_LISTED) };
  },

  async "user-detail"({ uid }) {
    if (!uid) throw new HttpError(400, "uid is required");
    const [user, snap, membership] = await Promise.all([
      adminAuth.getUser(String(uid)).catch(() => null),
      adminDb.collection("users").doc(String(uid)).get(),
      adminDb.collection("memberships").doc(String(uid)).get(),
    ]);
    if (!user) throw new HttpError(404, "No such user.");
    const d = snap.exists ? snap.data() : {};
    return {
      user: userRow(user),
      subscriptions: d.subscriptions || {},
      streak: d.streak || null,
      stats: { xp: d.xp || 0, doubts: d.totalDoubtsAsked || 0, tests: d.totalTestsCompleted || 0 },
      college: membership.exists ? { collegeId: membership.data().collegeId, role: membership.data().role } : null,
    };
  },

  async videos() {
    const lessons = sortLessons(await catalogLessons());
    return {
      lessons: await Promise.all(lessons.map(async (l) => ({
        code: l.code,
        durationSec: l.durationSec || null,
        updatedAt: l.updatedAt || null,
        poster: l.posterRef ? await getPlaybackUrl(l.posterRef) : null,
        variants: Object.fromEntries(Object.entries(l.variants || {}).map(([k, v]) => [k, { durationSec: v.durationSec, width: v.width, height: v.height, bytes: v.bytes }])),
      }))),
    };
  },

  async "video-preview"({ code, variant }) {
    const info = requireTopic(code);
    const lesson = (await catalogLessons()).find((l) => l.code === info.code);
    const ref = lesson?.variants?.[requireVariant(variant)]?.ref;
    if (!ref) throw new HttpError(404, "That video isn't uploaded.");
    return { url: await getPlaybackUrl(ref) };
  },

  async "video-upload-urls"({ code, variants = [], poster = false }) {
    const info = requireTopic(code);
    const keys = lessonObjectKeys(info);
    const urls = {};
    for (const v of variants) urls[requireVariant(v)] = (await presignR2Put(keys[v])).url;
    if (poster) urls.poster = (await presignR2Put(keys.poster)).url;
    return { code: info.code, urls };
  },

  async "video-save"({ code, variants = {}, poster = false }) {
    const info = requireTopic(code);
    const keys = lessonObjectKeys(info);
    const uploaded = {};
    for (const [v, meta] of Object.entries(variants)) {
      requireVariant(v);
      const head = await headR2(keys[v]);
      if (!head || !head.bytes) throw new HttpError(400, `The ${v} file didn't reach storage. Upload it again.`);
      if (head.bytes > MAX_VIDEO_BYTES) throw new HttpError(400, "Videos must be under 2 GB.");
      const num = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Math.round(Number(x)) : null);
      uploaded[v] = { ref: `r2://${keys[v]}`, durationSec: num(meta?.durationSec), width: num(meta?.width), height: num(meta?.height), bytes: head.bytes };
    }
    if (!Object.keys(uploaded).length) throw new HttpError(400, "Nothing to save.");
    let posterRef;
    if (poster) {
      if (!(await headR2(keys.poster))) throw new HttpError(400, "The thumbnail didn't reach storage. Upload again.");
      posterRef = `r2://${keys.poster}`;
    }
    const docRef = adminDb.collection(LESSON_VIDEO_COLLECTION).doc(info.subject);
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const list = snap.exists ? snap.data().lessons || [] : [];
      tx.set(docRef, { subject: info.subject, lessons: upsertLesson(list, info.code, uploaded, posterRef), updatedAt: Date.now() }, { merge: true });
    });
    return { ok: true, code: info.code };
  },

  async "video-delete"({ code, variant }) {
    const info = requireTopic(code);
    if (variant) requireVariant(variant);
    const docRef = adminDb.collection(LESSON_VIDEO_COLLECTION).doc(info.subject);
    let removedRefs = [];
    await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const list = snap.exists ? snap.data().lessons || [] : [];
      const result = removeLessonVariant(list, info.code, variant);
      removedRefs = result.removedRefs;
      tx.set(docRef, { subject: info.subject, lessons: result.lessons, updatedAt: Date.now() }, { merge: true });
    });
    // Catalog first, files second: a failed file delete leaves an orphan object, never a
    // catalog entry pointing at a missing file.
    await Promise.all(removedRefs.filter(r2KeyFromRef).map((ref) => deleteAudio(ref).catch((e) => console.error("R2 delete failed:", ref, e))));
    return { ok: true, removed: removedRefs.length };
  },
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body || {};
  const action = ACTIONS[body.action];
  if (!Object.hasOwn(ACTIONS, String(body.action)) || !action) return res.status(400).json({ error: "Unknown action" });
  try {
    const admin = await requireAdmin(req);
    return res.status(200).json(await action(body, admin));
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    console.error(`admin ${body.action} failed:`, e);
    return res.status(500).json({ error: "Something went wrong on the server." });
  }
}
