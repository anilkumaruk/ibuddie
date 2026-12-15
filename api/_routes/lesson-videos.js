import { FieldValue } from "firebase-admin/firestore";
import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { getPlaybackUrl } from "../../lib/storage.js";
import { LESSON_VIDEO_COLLECTION, topicInfo, sortLessons } from "../../lib/lessonVideos.js";
import { VIDEO_EVENTS } from "../../lib/adminOps.js";
import { isAnonymousToken } from "../../lib/guestQuota.js";

// Video lessons for AI Lecture. Catalog: one Firestore doc per subject
// (lessonVideos/{subject}.lessons — written by scripts/upload-lesson-videos.js), so opening
// AI Lecture costs one read no matter how many videos exist. Files live in R2 as private
// objects; every response carries fresh presigned URLs (≈1 hour), and the player re-requests
// them if one expires mid-lesson. Any signed-in session may load the list; a guest
// (Firebase anonymous) gets a playable link only for the first lesson of each subject, as a
// free preview — the rest come back `locked` with no links, so they can't be watched.
//
// { event: "start"|"half"|"complete", code } instead of { subject } records a view for the
// admin panel's Video stats: videoStats/{subject} = { [code]: { start, half, complete, lastAt } }.
// The player sends each event at most once per lesson per day per browser.

async function recordEvent(code, event) {
  const info = topicInfo(code);
  if (!info || !VIDEO_EVENTS.includes(event)) return false;
  // Nested object + merge: codes contain dots, so they must never be used as field paths.
  await adminDb.collection("videoStats").doc(info.subject).set(
    { [info.code]: { [event]: FieldValue.increment(1), lastAt: Date.now() } },
    { merge: true },
  );
  return true;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!token) return res.status(401).json({ error: "auth_required" });
  let guest = false;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    guest = isAnonymousToken(decoded);
  } catch {
    return res.status(401).json({ error: "auth_required" });
  }

  if (req.body?.event) {
    try {
      const ok = await recordEvent(String(req.body.code || ""), String(req.body.event));
      return res.status(ok ? 200 : 400).json({ ok });
    } catch (e) {
      console.error("video event failed:", e.message);
      return res.status(200).json({ ok: false }); // stats are best-effort
    }
  }

  const subject = String(req.body?.subject || "");
  if (!subject) return res.status(400).json({ error: "subject is required" });

  try {
    const snap = await adminDb.collection(LESSON_VIDEO_COLLECTION).doc(subject).get();
    const lessons = sortLessons(snap.exists ? snap.data().lessons || [] : []);
    // Names come from the topic map at read time, so renaming a topic never needs a re-upload.
    const signed = await Promise.all(lessons.map(async (l, i) => (guest && i > 0 ? {
      code: l.code,
      year: l.year,
      chapterNo: l.chapterNo,
      chapter: topicInfo(l.code)?.chapter || l.chapter,
      appChapter: topicInfo(l.code)?.appChapter || null,
      lessonNo: l.lessonNo,
      title: topicInfo(l.code)?.title || l.title,
      durationSec: l.durationSec || null,
      poster: l.posterRef ? await getPlaybackUrl(l.posterRef) : null,
      sources: { landscape: null, portrait: null },
      locked: true,
    } : {
      code: l.code,
      year: l.year,
      chapterNo: l.chapterNo,
      chapter: topicInfo(l.code)?.chapter || l.chapter,
      appChapter: topicInfo(l.code)?.appChapter || null,
      lessonNo: l.lessonNo,
      title: topicInfo(l.code)?.title || l.title,
      durationSec: l.durationSec || null,
      poster: l.posterRef ? await getPlaybackUrl(l.posterRef) : null,
      sources: {
        landscape: l.variants?.landscape ? await getPlaybackUrl(l.variants.landscape.ref) : null,
        portrait: l.variants?.portrait ? await getPlaybackUrl(l.variants.portrait.ref) : null,
      },
    })));
    return res.status(200).json({ lessons: signed });
  } catch (e) {
    console.error("lesson-videos failed:", e);
    return res.status(500).json({ error: "Couldn't load video lessons." });
  }
}
