import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, ArrowLeft, SkipForward, RotateCcw, Smartphone, Monitor, MessageSquare, ListChecks, Maximize, X } from "lucide-react";
import { authHeaders } from "./apiAuth.js";
import { fmt, store, read, posKey, doneKey, progressOf, WATCHED_AT } from "./lessonProgress.js";
import { T } from "./theme.js";

// Video lessons inside AI Lecture: a lesson list and a player. Catalog + presigned R2 URLs
// come from /api/lesson-videos (see AiLecture.jsx). Watch progress is kept per device in
// localStorage — resume position per lesson+orientation, and a "watched" mark at 90%.
//
// For the admin panel's Video stats, the player also reports "start" (3 s of playback),
// "half" (50%) and "complete" (90% or the end) — each at most once per lesson per day on
// this device, so re-watching or scrubbing doesn't inflate the numbers.

const INK = T.ink;
const TEXT = T.ink;
const MUTED = T.ink3;
const BORDER = T.rule;
const GOLD = T.gold;
const GOLD_DARK = T.goldDark;
const GREEN = T.green;
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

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

// Phones and tablets get iBuddie's own full-screen view instead of the browser's: real
// full screen makes Chrome show "ai.ibuddie.in – Drag from top… to exit full screen" over
// the lesson, and a page can't hide that. Laptops keep the browser's full screen.
const TOUCH = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

function useViewport(on) {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    if (!on) return;
    const update = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("orientationchange", update); };
  }, [on]);
  return size;
}

function prefersPortrait() {
  return typeof window !== "undefined" && window.innerWidth < 700 && window.innerHeight > window.innerWidth;
}

// The chapter's lessons as rows: watched ✓, the playing one highlighted (REDESIGN_SPEC.md §5,
// AI Lecture "Up next" and the laptop lesson list).
export function Playlist({ lessons, current, onPlay, title }) {
  if (!lessons.length) return null;
  return (
    <div>
      {title && <div style={{ fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: MUTED, margin: "0 2px 8px" }}>{title}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {lessons.map((l) => {
          const progress = progressOf(l);
          const playing = l.code === current;
          return (
            <button
              key={l.code}
              onClick={() => !playing && onPlay(l.code)}
              aria-current={playing ? "true" : undefined}
              style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: 6, borderRadius: 12, border: "none", background: playing ? T.goldSoft : "transparent", cursor: playing ? "default" : "pointer", textAlign: "left", fontFamily: "inherit" }}
            >
              <div style={{ position: "relative", width: 84, aspectRatio: "16 / 9", borderRadius: 8, overflow: "hidden", flexShrink: 0, background: INK }}>
                {l.poster
                  ? <img src={l.poster} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                  : <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: T.font.mono, fontSize: 11, color: "rgba(242,239,231,.8)" }}>{l.chapterNo}.{l.lessonNo}</span>}
                {progress > 0 && !playing && (
                  <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, background: "rgba(255,255,255,0.35)" }}>
                    <div style={{ width: `${progress * 100}%`, height: "100%", background: progress === 1 ? "#4CAF7A" : GOLD }} />
                  </div>
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, lineHeight: "18px", fontWeight: playing ? 700 : 600, color: TEXT, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{l.title}</div>
                <div style={{ fontSize: 11.5, color: playing ? GOLD_DARK : MUTED, marginTop: 2 }}>
                  {playing ? "Playing" : progress === 1 ? "Watched" : l.durationSec ? fmt(l.durationSec) : `Lesson ${l.chapterNo}.${l.lessonNo}`}
                </div>
              </div>
              {progress === 1 && !playing && <CheckCircle2 size={16} color={GREEN} style={{ flexShrink: 0, marginRight: 4 }} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// lessons: the playlist (same chapter), code: lesson to start with.
// onRefresh(): re-fetches the catalog when a presigned URL has expired; resolves when done.
export function LessonVideoPlayer({ lessons, code, onBack, onRefresh, onSelect, wide, onAsk }) {
  const lesson = lessons.find((l) => l.code === code) || lessons[0];
  const both = !!(lesson?.sources.landscape && lesson?.sources.portrait);
  const [variant, setVariant] = useState(() =>
    lesson?.sources.portrait && (prefersPortrait() || !lesson.sources.landscape) ? "portrait" : "landscape");
  const [speed, setSpeed] = useState(1);
  const [resumedAt, setResumedAt] = useState(null);
  const [ended, setEnded] = useState(false);
  const [full, setFull] = useState(false); // iBuddie's own full-screen view (touch devices)
  const viewport = useViewport(full);
  const videoRef = useRef(null);
  const lastSaved = useRef(0);
  const pendingSeek = useRef(null); // set when reloading after an expired URL or switching full screen
  const resumePlaying = useRef(true); // whether to play after that seek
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

  // Full screen is drawn straight on <body> (a portal), above the tab bar and outside any
  // moving page or card that would trap a fixed layer. That makes a new <video>, so it picks
  // up from the same second (and keeps playing if it was).
  function switchFull(on) {
    const v = videoRef.current;
    if (v) {
      pendingSeek.current = v.currentTime || 0;
      resumePlaying.current = !v.paused;
    }
    setFull(on);
  }

  // While full screen: no page scrolling, and the phone's Back button exits it.
  useEffect(() => {
    if (!full) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    history.pushState({ ibVideoFull: true }, "");
    const onPop = () => switchFull(false);
    window.addEventListener("popstate", onPop);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("popstate", onPop);
      if (history.state?.ibVideoFull) history.back();
    };
  }, [full]);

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
      if (resumePlaying.current) v.play().catch(() => {});
      else v.pause();
      resumePlaying.current = true;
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

  // A wide lesson on an upright phone turns sideways to fill the screen (and a phone lesson
  // on a sideways screen turns upright), like the browser's full screen would.
  const turn = full && (isPortrait ? viewport.w > viewport.h : viewport.h > viewport.w);
  const frame = !full ? { position: "relative" } : {
    position: "fixed", zIndex: 2147483000, background: "#000", top: "50%", left: "50%",
    width: turn ? viewport.h : viewport.w, height: turn ? viewport.w : viewport.h,
    transform: `translate(-50%, -50%)${turn ? " rotate(90deg)" : ""}`,
  };
  const roundBtn = { position: "absolute", top: 10, right: 10, width: 40, height: 40, borderRadius: 999, border: "none", background: "rgba(0,0,0,0.55)", color: "#FFF", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", zIndex: 2 };

  const playerBox = (
    <>
      <video
        key={src}
        ref={videoRef}
        src={src}
        poster={lesson.poster || undefined}
        controls
        playsInline
        autoPlay
        preload="metadata"
        controlsList={TOUCH ? "nodownload nofullscreen" : "nodownload"}
        onContextMenu={(e) => e.preventDefault()}
        onLoadedMetadata={onLoadedMetadata}
        onTimeUpdate={onTimeUpdate}
        onError={onError}
        onEnded={onEnded}
        style={full
          ? { width: "100%", height: "100%", objectFit: "contain", background: "#000", display: "block" }
          : { width: "100%", aspectRatio: isPortrait ? "9 / 16" : "16 / 9", maxHeight: isPortrait ? "78vh" : undefined, background: INK, borderRadius: 16, display: "block" }}
      />
      {TOUCH && (full || !ended) && (
        full
          ? <button onClick={() => switchFull(false)} aria-label="Exit full screen" style={roundBtn}><X size={20} /></button>
          : <button onClick={() => switchFull(true)} aria-label="Full screen" style={{ ...roundBtn, width: 36, height: 36 }}><Maximize size={17} /></button>
      )}
      {ended && (
        <div style={{ position: "absolute", inset: 0, borderRadius: full ? 0 : 16, background: "rgba(23,20,15,0.82)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 12, color: T.card, padding: 16, textAlign: "center" }}>
          <CheckCircle2 size={30} color="#4CAF7A" />
          <div style={{ fontSize: 15, fontWeight: 700 }}>Lesson complete</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {next && (
              <button onClick={() => onSelect(next.code)} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10, border: "none", background: GOLD, color: T.card, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
                <SkipForward size={15} /> Next: {next.title}
              </button>
            )}
            <button onClick={() => { setEnded(false); videoRef.current.currentTime = 0; videoRef.current.play().catch(() => {}); }} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.4)", background: "transparent", color: T.card, fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
              <RotateCcw size={14} /> Watch again
            </button>
          </div>
        </div>
      )}
    </>
  );

  const side = wide && !isPortrait; // laptop: player on the left, the chapter's lessons on the right
  const upNext = side ? lessons : lessons.slice(idx + 1);
  const pill = (on) => ({ height: 30, padding: "0 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", border: `1px solid ${on ? INK : BORDER}`, background: on ? INK : T.card, color: on ? T.paper : TEXT });

  return (
    <div style={{ maxWidth: side ? 1180 : isPortrait ? 760 : 820, margin: "0 auto", width: "100%" }}>
      <button onClick={onBack} style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 36, padding: "0 2px", marginBottom: 6, border: "none", background: "transparent", color: MUTED, fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
        <ArrowLeft size={15} /> {lesson.chapter || "Chapters"}
      </button>

      <div style={side ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 300px", gap: 24, alignItems: "flex-start" } : { display: isPortrait ? "flex" : "block", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ minWidth: 0, flex: isPortrait ? "0 0 auto" : undefined, width: isPortrait ? "min(100%, 360px)" : undefined, margin: isPortrait ? "0 auto" : 0 }}>
          {full ? (
            <>
              {/* Keeps the page's layout while the video is shown full screen. */}
              <div style={{ width: "100%", aspectRatio: isPortrait ? "9 / 16" : "16 / 9", maxHeight: isPortrait ? "78vh" : undefined, background: INK, borderRadius: 16 }} />
              {createPortal(<div style={frame}>{playerBox}</div>, document.body)}
            </>
          ) : (
            <div style={frame}>{playerBox}</div>
          )}

          <div style={{ display: "flex", alignItems: "flex-start", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 220px", minWidth: 0 }}>
              <div style={{ fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", color: GOLD_DARK }}>
                LESSON {lesson.chapterNo}.{lesson.lessonNo}{lessons.length > 1 && idx >= 0 ? ` · ${idx + 1} OF ${lessons.length}` : ""}
              </div>
              <div style={{ fontFamily: T.font.display, fontSize: 20, lineHeight: "25px", fontWeight: 700, letterSpacing: "-0.01em", color: TEXT, marginTop: 2 }}>{lesson.title}</div>
            </div>
            {both && (
              <div style={{ display: "flex", gap: 4, background: T.sunk, borderRadius: 10, padding: 3 }}>
                {[["landscape", Monitor, "Wide"], ["portrait", Smartphone, "Phone"]].map(([v, Icon, label]) => (
                  <button key={v} onClick={() => setVariant(v)} title={`${label} version`} style={{ display: "inline-flex", alignItems: "center", gap: 5, border: "none", borderRadius: 8, padding: "5px 10px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", background: variant === v ? INK : "transparent", color: variant === v ? T.card : MUTED }}>
                    <Icon size={13} /> {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", margin: "12px 0" }}>
            <span style={{ fontSize: 12, color: MUTED, fontWeight: 600, marginRight: 2 }}>Speed</span>
            {SPEEDS.map((s) => <button key={s} onClick={() => setSpeed(s)} aria-pressed={speed === s} style={pill(speed === s)}>{s}×</button>)}
            {resumedAt !== null && (
              <span style={{ fontSize: 12, color: MUTED, marginLeft: "auto" }}>
                Resumed from {fmt(resumedAt)} ·{" "}
                <span onClick={() => { videoRef.current.currentTime = 0; setResumedAt(null); }} style={{ color: GOLD_DARK, fontWeight: 600, cursor: "pointer" }}>Start over</span>
              </span>
            )}
          </div>

          {onAsk && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              <button onClick={() => onAsk(`I'm watching the lesson "${lesson.title}"${lesson.chapter ? ` (${lesson.chapter})` : ""}. Explain its key idea simply, with one worked example.`)} style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 40, padding: "0 14px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, color: TEXT, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                <MessageSquare size={15} /> Ask about this lesson
              </button>
              <button onClick={() => onAsk(`Quiz me on "${lesson.title}"${lesson.chapter ? ` (${lesson.chapter})` : ""}: ask me 3 short exam-style questions one at a time, and wait for my answer before showing each solution.`)} style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 40, padding: "0 14px", borderRadius: 12, border: "none", background: INK, color: T.paper, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                <ListChecks size={15} /> Quiz me
              </button>
            </div>
          )}
        </div>

        {lessons.length > 1 && (side || upNext.length > 0) && (
          <div style={{ flex: 1, minWidth: 220 }}>
            <Playlist lessons={upNext} current={lesson.code} onPlay={onSelect} title={side ? "In this chapter" : "Up next"} />
          </div>
        )}
      </div>
    </div>
  );
}
