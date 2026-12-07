// Per-device watch progress for video lessons, kept in localStorage: resume position per
// lesson+orientation, and a "watched" mark once 90% has been seen. Shared by the player
// (LessonVideo.jsx) and the AI Lecture chapter list.

export const WATCHED_AT = 0.9;

export function fmt(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    // private mode / storage blocked — progress just isn't remembered
  }
}

export function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export const posKey = (code, variant) => `ibuddie_video_pos_${code}_${variant}`;
export const doneKey = (code) => `ibuddie_video_done_${code}`;

export function progressOf(lesson) {
  if (read(doneKey(lesson.code))) return 1;
  const pos = Number(read(posKey(lesson.code, "landscape")) || read(posKey(lesson.code, "portrait")) || 0);
  return lesson.durationSec ? Math.min(pos / lesson.durationSec, 0.99) : 0;
}

