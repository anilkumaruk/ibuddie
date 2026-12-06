import { useEffect, useRef, useState } from "react";
import { Play, CheckCircle2, ArrowLeft, Film, SkipForward, RotateCcw, Smartphone, Monitor } from "lucide-react";
import { authHeaders } from "./apiAuth.js";

// Video lessons inside AI Lecture: a lesson list and a player. Catalog + presigned R2 URLs
// come from /api/lesson-videos (see AiLecture.jsx). Watch progress is kept per device in
// localStorage — resume position per lesson+orientation, and a "watched" mark at 90%.
//
// For the admin panel's Video stats, the player also reports "start" (3 s of playback),
// "half" (50%) and "complete" (90% or the end) — each at most once per lesson per day on
// this device, so re-watching or scrubbing doesn't inflate the numbers.

const INK = "#17140F";
const TEXT = "#2B2018";
const MUTED = "#8C7D6B";
const BORDER = "#E4E2DA";
const GOLD = "#B8860B";
const GOLD_DARK = "#8F6A08";
const GREEN = "#2F6B4A";
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const WATCHED_AT = 0.9;

function fmt(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function store(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(value));
  } catch {
    // private mode / storage blocked — progress just isn't remembered
  }
}

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

const STARTED_AFTER_SEC = 3;
const today = () => new Date().toDateString();

function trackVideo(code, event) {
  const key = `ibuddie_video_evt_${code}_${event}`;
  if (read(key) === today()) return;
  store(key, today());
  authHeaders()
    .then((headers) => fetch("/api/lesson-videos", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ event, code }),
      keepalive: true,
    }))
    .catch(() => {}); // stats are best-effort
}

const posKey = (code, variant) => `ibuddie_video_pos_${code}_${variant}`;
const doneKey = (code) => `ibuddie_video_done_${code}`;

function progressOf(lesson) {
  if (read(doneKey(lesson.code))) return 1;
  const pos = Number(read(posKey(lesson.code, "landscape")) || read(posKey(lesson.code, "portrait")) || 0);
  return lesson.durationSec ? Math.min(pos / lesson.durationSec, 0.99) : 0;
}

function prefersPortrait() {
  return typeof window !== "undefined" && window.innerWidth < 700 && window.innerHeight > window.innerWidth;
}

export function VideoLessonList({ lessons, onPlay, title, compact }) {
  if (!lessons.length) return null;
  return (
    <div>
      {title && (
        <div style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 700, color: TEXT, marginBottom: 10 }}>
          <Film size={15} color={GOLD} /> {title}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: compact ? "1fr" : "repeat(auto-fill, minmax(200px, 1fr))", gap: 10 }}>
        {lessons.map((l) => {
          const progress = progressOf(l);
          return (
            <button
              key={l.code}
              onClick={() => onPlay(l.code)}
              style={{ textAlign: "left", border: `1px solid ${BORDER}`, borderRadius: 12, padding: 0, background: "#FFFFFF", cursor: "pointer", overflow: "hidden", fontFamily: "inherit", display: compact ? "flex" : "block" }}
            >
              <div style={{ position: "relative", aspectRatio: "16 / 9", width: compact ? 132 : "100%", flexShrink: 0, background: INK }}>
                {l.poster && <img src={l.poster} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
                <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <div style={{ width: 36, height: 36, borderRadius: "50%", background: "rgba(23,20,15,0.72)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Play size={16} color="#FFFFFF" fill="#FFFFFF" style={{ marginLeft: 2 }} />
                  </div>
                </div>
                {l.durationSec && <span style={{ position: "absolute", right: 6, bottom: 6, fontSize: 10.5, fontWeight: 700, color: "#FFFFFF", background: "rgba(23,20,15,0.78)", borderRadius: 4, padding: "1px 5px" }}>{fmt(l.durationSec)}</span>}
                {progress > 0 && (
                  <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, background: "rgba(255,255,255,0.35)" }}>
                    <div style={{ width: `${progress * 100}%`, height: "100%", background: progress === 1 ? "#4CAF7A" : GOLD }} />
                  </div>
                )}
              </div>
              <div style={{ padding: "8px 10px" }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: GOLD_DARK, letterSpacing: "0.03em" }}>
                  LESSON {l.chapterNo}.{l.lessonNo}
                  {progress === 1 && <span style={{ color: GREEN, marginLeft: 6, display: "inline-flex", alignItems: "center", gap: 3, verticalAlign: "middle" }}><CheckCircle2 size={11} /> Watched</span>}
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: TEXT, lineHeight: 1.35 }}>{l.title}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// lessons: the playlist (same chapter), code: lesson to start with.
// onRefresh(): re-fetches the catalog when a presigned URL has expired; resolves when done.
export function LessonVideoPlayer({ lessons, code, onBack, onRefresh, onSelect }) {
  const lesson = lessons.find((l) => l.code === code) || lessons[0];
  const both = !!(lesson?.sources.landscape && lesson?.sources.portrait);
  const [variant, setVariant] = useState(() =>
    lesson?.sources.portrait && (prefersPortrait() || !lesson.sources.landscape) ? "portrait" : "landscape");
  const [speed, setSpeed] = useState(1);
  const [resumedAt, setResumedAt] = useState(null);
  const [ended, setEnded] = useState(false);
  const videoRef = useRef(null);
  const lastSaved = useRef(0);
  const pendingSeek = useRef(null); // set when reloading after an expired URL
  const retried = useRef(false);
  const tracked = useRef(new Set()); // events already sent for this lesson in this session

  const src = lesson?.sources[variant] || lesson?.sources.landscape || lesson?.sources.portrait;
  const idx = lessons.findIndex((l) => l.code === lesson?.code);
  const next = idx >= 0 ? lessons[idx + 1] : null;

  useEffect(() => {
    setEnded(false);
    setResumedAt(null);
    retried.current = false;
    pendingSeek.current = null;
  }, [lesson?.code, variant]);

  useEffect(() => {
    tracked.current = new Set();
  }, [lesson?.code]);

  function track(event) {
    if (tracked.current.has(event)) return;
    tracked.current.add(event);
    trackVideo(lesson.code, event);
  }

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, src]);

  if (!lesson) return null;
  const isPortrait = variant === "portrait" && lesson.sources.portrait;

  function onLoadedMetadata(e) {
    const v = e.currentTarget;
    v.playbackRate = speed;
    if (pendingSeek.current !== null) {
      v.currentTime = pendingSeek.current;
      pendingSeek.current = null;
      v.play().catch(() => {});
      return;
    }
    const saved = Number(read(posKey(lesson.code, variant)) || 0);
    if (saved > 5 && saved < v.duration - 10) {
      v.currentTime = saved;
      setResumedAt(saved);
    }
  }

  function onTimeUpdate(e) {
    const v = e.currentTarget;
    if (Math.abs(v.currentTime - lastSaved.current) >= 5) {
      lastSaved.current = v.currentTime;
      store(posKey(lesson.code, variant), Math.floor(v.currentTime));
    }
    if (!v.paused && v.currentTime >= STARTED_AFTER_SEC) track("start");
    if (v.duration) {
      const at = v.currentTime / v.duration;
      if (at >= 0.5) track("half");
      if (at >= WATCHED_AT) {
        store(doneKey(lesson.code), 1);
        track("complete");
      }
    }
  }

  async function onError() {
    // Most likely the ~1h presigned URL expired while paused: fetch fresh URLs once and
    // continue from the same spot.
    if (retried.current || !onRefresh) return;
    retried.current = true;
    pendingSeek.current = videoRef.current?.currentTime || 0;
    await onRefresh();
  }

  function onEnded() {
    store(posKey(lesson.code, variant), null);
    store(doneKey(lesson.code), 1);
    track("start");
    track("complete");
    setEnded(true);
  }

  return (
    <div style={{ maxWidth: isPortrait ? 760 : 1000, margin: "0 auto", width: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 10, border: `1px solid ${BORDER}`, background: "#FFFFFF", color: TEXT, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          <ArrowLeft size={14} /> Chapters
        </button>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: GOLD_DARK, letterSpacing: "0.03em" }}>{lesson.chapter?.toUpperCase()} · LESSON {lesson.chapterNo}.{lesson.lessonNo}</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: TEXT }}>{lesson.title}</div>
        </div>
        {both && (
          <div style={{ display: "flex", gap: 4, background: "#F7F5EF", borderRadius: 10, padding: 3 }}>
            {[["landscape", Monitor, "Wide"], ["portrait", Smartphone, "Phone"]].map(([v, Icon, label]) => (
              <button key={v} onClick={() => setVariant(v)} title={`${label} version`} style={{ display: "inline-flex", alignItems: "center", gap: 5, border: "none", borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", background: variant === v ? INK : "transparent", color: variant === v ? "#FFFFFF" : MUTED }}>
                <Icon size={13} /> {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: isPortrait ? "flex" : "block", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ position: "relative", flex: isPortrait ? "0 0 auto" : undefined, width: isPortrait ? "min(100%, 360px)" : "100%", margin: isPortrait ? "0 auto" : 0 }}>
          <video
            key={src}
            ref={videoRef}
            src={src}
            poster={lesson.poster || undefined}
            controls
            playsInline
            autoPlay
            preload="metadata"
            controlsList="nodownload"
            onContextMenu={(e) => e.preventDefault()}
            onLoadedMetadata={onLoadedMetadata}
            onTimeUpdate={onTimeUpdate}
            onError={onError}
            onEnded={onEnded}
            style={{ width: "100%", aspectRatio: isPortrait ? "9 / 16" : "16 / 9", maxHeight: isPortrait ? "78vh" : undefined, background: INK, borderRadius: 14, display: "block" }}
          />
          {ended && (
            <div style={{ position: "absolute", inset: 0, borderRadius: 14, background: "rgba(23,20,15,0.82)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: "#FFFFFF", padding: 16, textAlign: "center" }}>
              <CheckCircle2 size={30} color="#4CAF7A" />
              <div style={{ fontSize: 15, fontWeight: 700 }}>Lesson complete</div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                {next && (
                  <button onClick={() => onSelect(next.code)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10, border: "none", background: GOLD, color: "#FFFFFF", fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
                    <SkipForward size={15} /> Next: {next.title}
                  </button>
                )}
                <button onClick={() => { setEnded(false); videoRef.current.currentTime = 0; videoRef.current.play().catch(() => {}); }} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.4)", background: "transparent", color: "#FFFFFF", fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
                  <RotateCcw size={14} /> Watch again
                </button>
              </div>
            </div>
          )}
        </div>

        <div style={{ flex: 1, minWidth: 220, marginTop: isPortrait ? 0 : 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: MUTED, fontWeight: 600 }}>Speed</span>
            {SPEEDS.map((s) => (
              <button key={s} onClick={() => setSpeed(s)} style={{ padding: "4px 9px", borderRadius: 999, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: speed === s ? `1.5px solid ${GOLD}` : `1px solid ${BORDER}`, background: speed === s ? "#B8860B14" : "#FFFFFF", color: speed === s ? GOLD_DARK : TEXT }}>{s}×</button>
            ))}
            {resumedAt !== null && (
              <span style={{ fontSize: 12, color: MUTED, marginLeft: "auto" }}>
                Resumed from {fmt(resumedAt)} ·{" "}
                <span onClick={() => { videoRef.current.currentTime = 0; setResumedAt(null); }} style={{ color: GOLD_DARK, fontWeight: 600, cursor: "pointer" }}>Start over</span>
              </span>
            )}
          </div>
          {lessons.length > 1 && (
            <VideoLessonList lessons={lessons.filter((l) => l.code !== lesson.code)} onPlay={onSelect} title="More in this chapter" compact={isPortrait} />
          )}
        </div>
      </div>
    </div>
  );
}
