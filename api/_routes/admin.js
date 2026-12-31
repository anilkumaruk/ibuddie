import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { userRow, summarizeUsers, filterUsers, summarizeVideos } from "../../lib/admin.js";
import {
  LESSON_VIDEO_COLLECTION, VIDEO_VARIANTS, topicInfo, allTopics, lessonObjectKeys, sortLessons,
  upsertLesson, removeLessonVariant,
} from "../../lib/lessonVideos.js";
import { getPlaybackUrl, presignR2Put, headR2, deleteAudio, r2KeyFromRef } from "../../lib/storage.js";
import { collegeStatus } from "../../lib/adminOps.js";
import { HttpError, requireAdmin, allUserRows, catalogLessons, countWhere } from "../_admin/shared.js";
import { USER_ACTIONS } from "../_admin/users.js";
import { COLLEGE_ACTIONS } from "../_admin/colleges.js";
import { INBOX_ACTIONS } from "../_admin/inbox.js";
import { CONTENT_ACTIONS } from "../_admin/content.js";
import { STATS_ACTIONS, aiSummary } from "../_admin/stats.js";
import { PLAN_ACTIONS } from "../_admin/plans.js";
import { BANK_ACTIONS } from "../_admin/bank.js";
import { LICENSE_ACTIONS } from "../_admin/licenses.js";
import { WHATSAPP_ACTIONS } from "../_admin/whatsapp.js";
import { EMAIL_ACTIONS } from "../_admin/email.js";
import { BATTLE_ACTIONS } from "../_admin/battles.js";
import { DIAGRAM_ACTIONS } from "../_admin/diagrams.js";
import { POSTER_ACTIONS } from "../_admin/posters.js";
import { SUBSCRIPTION_KEYS } from "../../lib/plans.js";
import { planHistory } from "../../lib/funnel.js";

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
//
// Other pages' actions live in api/_admin/ (users, colleges, inbox, content, stats) and are
// merged into ACTIONS below.

const MAX_USERS_LISTED = 200;
const MAX_VIDEO_BYTES = 2 * 1024 ** 3;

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

  // Sidebar counters: colleges waiting for approval, unanswered messages, AI spend alerts.
  async badges() {
    const [pendingColleges, openFeedback, ai] = await Promise.all([
      countWhere(adminDb.collection("colleges").where("status", "==", "pending")).catch(() => 0),
      countWhere(adminDb.collection("feedback").where("status", "==", "open")).catch(() => 0),
      aiSummary(7).catch(() => null),
    ]);
    return { pendingColleges, openFeedback, aiAlerts: ai?.alerts || [], aiToday: ai?.today || null };
  },

  async overview() {
    const [rows, lessons, subCounts, colleges, ai] = await Promise.all([
      allUserRows(),
      catalogLessons(),
      // One count query per plan key (older haiku/sonnet ones included). A student with an
      // expired-but-not-yet-cleared flag still counts until they next open the app.
      Promise.all(SUBSCRIPTION_KEYS.map((k) => countWhere(adminDb.collection("users").where(`subscriptions.${k}.active`, "==", true)).catch(() => null))),
      countWhere(adminDb.collection("colleges")).catch(() => null),
      aiSummary(30).catch(() => null),
    ]);
    const recent = rows.filter((r) => r.method !== "Guest").sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 8);
    return {
      users: summarizeUsers(rows),
      recent,
      pro: subCounts.every((n) => n == null) ? null : Object.fromEntries(SUBSCRIPTION_KEYS.map((k, i) => [k, subCounts[i] || 0])),
      colleges,
      videos: summarizeVideos(lessons, allTopics().length),
      ai: ai ? { today: ai.today, month: { key: ai.month.key, calls: ai.month.calls, inr: ai.month.inr }, alerts: ai.alerts } : null,
    };
  },

  async users({ query, includeGuests }) {
    const rows = (await allUserRows()).filter((r) => includeGuests || r.method !== "Guest");
    const matched = filterUsers(rows, query).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return { total: rows.length, matched: matched.length, users: matched.slice(0, MAX_USERS_LISTED) };
  },

  async "user-detail"({ uid }) {
    if (!uid) throw new HttpError(400, "uid is required");
    const [user, snap, membership, trial, season] = await Promise.all([
      adminAuth.getUser(String(uid)).catch(() => null),
      adminDb.collection("users").doc(String(uid)).get(),
      adminDb.collection("memberships").doc(String(uid)).get(),
      adminDb.collection("trials").doc(String(uid)).get(),
      adminDb.collection("seasonPasses").doc(String(uid)).get(),
    ]);
    if (!user) throw new HttpError(404, "No such user.");
    const d = snap.exists ? snap.data() : {};
    const m = membership.exists ? membership.data() : null;
    const college = m ? await adminDb.collection("colleges").doc(m.collegeId).get() : null;
    return {
      user: userRow(user),
      subscriptions: d.subscriptions || {},
      planHistory: planHistory({ subscriptions: d.subscriptions || {}, trial: trial.exists ? trial.data() : null, season: season.exists ? season.data() : null }),
      streak: d.streak || null,
      stats: { xp: d.xp || 0, doubts: d.totalDoubtsAsked || 0, tests: d.totalTestsCompleted || 0 },
      college: m ? { collegeId: m.collegeId, role: m.role, name: college?.data()?.name || "", status: collegeStatus(college?.data()) } : null,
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

  ...USER_ACTIONS,
  ...COLLEGE_ACTIONS,
  ...INBOX_ACTIONS,
  ...CONTENT_ACTIONS,
  ...STATS_ACTIONS,
  ...PLAN_ACTIONS,
  ...BANK_ACTIONS,
  ...LICENSE_ACTIONS,
  ...WHATSAPP_ACTIONS,
  ...EMAIL_ACTIONS,
  ...BATTLE_ACTIONS,
  ...DIAGRAM_ACTIONS,
  ...POSTER_ACTIONS,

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
