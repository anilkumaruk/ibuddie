import { useEffect, useMemo, useState } from "react";
import { Presentation, Search, ChevronDown, ChevronRight, Play, CheckCircle2, Film, Loader2, Sparkles } from "lucide-react";
import { TOPIC_MAP } from "./data/topicMap.js";
import { topicCode } from "../lib/lessonVideos.js";
import { authHeaders } from "./apiAuth.js";
import { LessonVideoPlayer } from "./LessonVideo.jsx";
import { progressOf, fmt } from "./lessonProgress.js";
import { T } from "./theme.js";
import { Segmented, ProgressBar, EmptyState } from "./ui/kit.jsx";
import { SubjectChips } from "./topics/ImportantTopics.jsx";
import AiLectureReader from "./lectures/AiLectureReader.jsx";

// AI Lecture = the video lesson library, laid out chapter-wise and then topic-wise from the
// Karnataka PUC topic map (src/data/topicMap.js). Every topic is listed; topics with an
// uploaded video play it, the rest say "Coming soon". Videos come from /api/lesson-videos
// (one catalog read per subject, with presigned R2 URLs). Layout follows REDESIGN_SPEC.md §5
// (phase 6): no card on phones, chapter cards with a watched bar, and the player in LessonVideo.jsx.
// Topics without a video offer an AI lecture (AI_COST_PLAN_SPEC.md §4): free when one is already in
// the library (aiCodes), otherwise written on request from the plan's lecture allowance.

const INK = T.ink;
const TEXT = T.ink;
const MUTED = T.ink3;
const BORDER = T.rule;
const GOLD = T.gold;
const GOLD_DARK = T.goldDark;
const GREEN = T.green;

const YEARS = [{ value: "2nd", label: "2nd PUC" }, { value: "1st", label: "1st PUC" }];

export default function AiLecture({ bp, subject, subjects, onSubject, isGeneral, onAsk, lectureLeft = 0, onRefusal, onUpgrade, onLectureWritten }) {
  const [pucYear, setPucYear] = useState("2nd"); // matches the default used by Mock Test / PYQ Bank / Formula Bank
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(() => new Set()); // chapter numbers expanded by the student
  const [videoLessons, setVideoLessons] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [activeVideo, setActiveVideo] = useState(null); // lesson code being watched
  const [aiCodes, setAiCodes] = useState(() => new Set()); // topics with an AI lecture in the library
  const [reading, setReading] = useState(null); // { code, title, chapter } of the AI lecture open

  async function loadAiCodes() {
    if (isGeneral || !subject) return;
    try {
      const res = await fetch("/api/bank", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ action: "lectures", subject: subject.label }),
      });
      const data = await res.json().catch(() => ({}));
      setAiCodes(new Set(Array.isArray(data.codes) ? data.codes : []));
    } catch {
      setAiCodes(new Set());
    }
  }

  // Video lessons for this subject. Also called by the player when a presigned URL expires.
  async function loadVideoLessons() {
    if (isGeneral || !subject) return;
    try {
      const res = await fetch("/api/lesson-videos", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ subject: subject.label }),
      });
      const data = await res.json().catch(() => ({}));
      setVideoLessons(Array.isArray(data.lessons) ? data.lessons : []);
    } catch {
      setVideoLessons([]);
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    setVideoLessons([]);
    setLoaded(false);
    setActiveVideo(null);
    setReading(null);
    setQuery("");
    setOpen(new Set());
    loadVideoLessons();
    loadAiCodes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject?.label, isGeneral]);

  const byCode = useMemo(() => new Map(videoLessons.map((v) => [v.code, v])), [videoLessons]);

  // Chapters for the chosen year, each topic paired with its video (if uploaded).
  const chapters = useMemo(() => {
    const map = TOPIC_MAP[subject?.label]?.[pucYear] || [];
    return map.map((ch, ci) => {
      const topics = ch.topics.map((title, ti) => {
        const code = topicCode(subject.label, pucYear, ci + 1, ti + 1);
        return { code, no: ti + 1, title, video: byCode.get(code) || null };
      });
      return { no: ci + 1, name: ch.name, topics, videos: topics.filter((t) => t.video).map((t) => t.video) };
    });
  }, [subject?.label, pucYear, byCode]);

  const q = query.trim().toLowerCase();
  const visible = q
    ? chapters
      .map((ch) => (ch.name.toLowerCase().includes(q) ? ch : { ...ch, topics: ch.topics.filter((t) => t.title.toLowerCase().includes(q)) }))
      .filter((ch) => ch.topics.length)
    : chapters;

  const totalVideos = chapters.reduce((n, ch) => n + ch.videos.length, 0);
  const totalTopics = chapters.reduce((n, ch) => n + ch.topics.length, 0);

  const watching = activeVideo ? byCode.get(activeVideo) : null;
  const playlist = watching ? chapters.find((ch) => ch.no === watching.chapterNo && watching.year === pucYear)?.videos || [watching] : [];

  function toggle(no) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(no)) next.delete(no);
      else next.add(no);
      return next;
    });
  }

  const phone = bp === "mobile";

  return (
    <div
      style={phone
        ? { flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }
        : { flex: 1, background: T.card, borderRadius: 18, border: `1px solid ${BORDER}`, padding: 24, display: "flex", flexDirection: "column", minHeight: 0, overflowY: "auto" }}
    >
      <style>{`.ailecture-topic:hover { background: ${T.paper}; }`}</style>

      {reading ? (
        <AiLectureReader
          key={reading.code}
          code={reading.code}
          title={reading.title}
          chapter={reading.chapter}
          cached={aiCodes.has(reading.code)}
          lectureLeft={lectureLeft}
          onBack={() => setReading(null)}
          onRefusal={onRefusal}
          onUpgrade={onUpgrade}
          onAsk={onAsk}
          onWritten={(code, fresh) => {
            setAiCodes((prev) => new Set(prev).add(code));
            if (fresh) onLectureWritten?.();
          }}
        />
      ) : watching ? (
        <LessonVideoPlayer
          lessons={playlist}
          code={activeVideo}
          onBack={() => setActiveVideo(null)}
          onSelect={setActiveVideo}
          onRefresh={loadVideoLessons}
          wide={bp === "laptop"}
          onAsk={onAsk}
        />
      ) : (
        <div style={{ maxWidth: 760, width: "100%", margin: "0 auto" }}>
          <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: TEXT, margin: "2px 0 4px" }}>AI Lecture</h1>
          <div style={{ fontSize: 13.5, color: MUTED, marginBottom: 14 }}>
            Video lessons, chapter by chapter
            {!isGeneral && subject && loaded && totalTopics > 0 && <> · {totalVideos} of {totalTopics} topics ready</>}
          </div>

          <SubjectChips subjects={subjects} value={isGeneral ? "general" : subject?.id} onChange={onSubject} />

          {isGeneral || !subject ? (
            <EmptyState icon={Presentation} text="Pick a subject above to open its video lessons." />
          ) : (
            <>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
                <div style={{ position: "relative", flex: "1 1 240px" }}>
                  <Search size={16} color={MUTED} style={{ position: "absolute", left: 14, top: 15, pointerEvents: "none" }} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${subject.label} chapters or topics…`}
                    aria-label="Search lessons"
                    style={{ width: "100%", boxSizing: "border-box", height: 46, padding: "0 14px 0 40px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 15, color: TEXT, fontFamily: "inherit" }}
                  />
                </div>
                <Segmented options={YEARS} value={pucYear} onChange={(y) => { setPucYear(y); setOpen(new Set()); }} style={{ flex: "0 1 220px" }} />
              </div>

              {!loaded && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: MUTED, marginBottom: 12 }}>
                  <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> Loading videos…
                </div>
              )}

              {visible.length === 0 ? (
                <EmptyState icon={Search} text={chapters.length ? `No ${subject.label} chapter or topic matches "${query}" in ${pucYear} PUC.` : `No ${pucYear} PUC chapters for ${subject.label} yet.`} />
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {visible.map((ch) => {
                    const expanded = Boolean(q) || open.has(ch.no);
                    const watched = ch.videos.filter((v) => progressOf(v) === 1).length;
                    return (
                      <div key={ch.no} style={{ border: `1px solid ${BORDER}`, borderRadius: 16, overflow: "hidden", background: T.card }}>
                        <button
                          onClick={() => toggle(ch.no)}
                          aria-expanded={expanded}
                          style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", minHeight: 60, border: "none", background: "transparent", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
                        >
                          <div style={{ fontFamily: T.font.mono, fontSize: 12, fontWeight: 600, color: ch.videos.length ? GOLD_DARK : MUTED, width: 26, flexShrink: 0 }}>{String(ch.no).padStart(2, "0")}</div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 14.5, fontWeight: 600, color: TEXT }}>{ch.name}</div>
                            <div style={{ fontSize: 12, color: MUTED, marginTop: 2, display: "flex", gap: 10, flexWrap: "wrap" }}>
                              <span>{ch.topics.length} topic{ch.topics.length === 1 ? "" : "s"}</span>
                              {ch.videos.length > 0 ? (
                                <span style={{ color: GOLD_DARK, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 3 }}><Film size={11} /> {ch.videos.length} video{ch.videos.length === 1 ? "" : "s"}</span>
                              ) : loaded ? (
                                <span>Coming soon</span>
                              ) : null}
                              {watched > 0 && <span style={{ color: GREEN, fontWeight: 600 }}>{watched} watched</span>}
                            </div>
                            {ch.videos.length > 0 && <ProgressBar value={watched / ch.videos.length} color={GREEN} style={{ height: 4, marginTop: 8, maxWidth: 220 }} />}
                          </div>
                          {expanded ? <ChevronDown size={17} color={MUTED} /> : <ChevronRight size={17} color={MUTED} />}
                        </button>

                        {expanded && (
                          <div style={{ borderTop: `1px solid ${BORDER}` }}>
                            {ch.topics.map((t) => <TopicRow key={t.code} chapterNo={ch.no} topic={t} loaded={loaded} onPlay={setActiveVideo} aiReady={aiCodes.has(t.code)} onLecture={() => setReading({ code: t.code, title: t.title, chapter: ch.name })} />)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function TopicRow({ chapterNo, topic, loaded, onPlay, aiReady, onLecture }) {
  const v = topic.video;
  const progress = v ? progressOf(v) : 0;
  const label = `${chapterNo}.${topic.no}`;
  if (!v) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", borderTop: `1px solid #F1EFE9` }}>
        <div style={{ width: 96, aspectRatio: "16 / 9", borderRadius: 7, flexShrink: 0, background: "#F3F1EC", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Film size={16} color="#C9C1B4" />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, letterSpacing: "0.03em" }}>TOPIC {label}</div>
          <div style={{ fontSize: 13, color: MUTED, lineHeight: 1.35 }}>{topic.title}</div>
        </div>
        {loaded && (
          <button
            onClick={onLecture}
            title={aiReady ? "Play the AI lecture" : "Video coming soon — get an AI lecture now"}
            style={{ display: "inline-flex", alignItems: "center", gap: 4, height: 30, padding: "0 10px", borderRadius: 8, border: `1px solid ${aiReady ? GOLD : BORDER}`, background: aiReady ? T.goldSoft : T.card, color: aiReady ? GOLD_DARK : TEXT, fontSize: 11.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", flexShrink: 0 }}
          >
            {aiReady ? <Play size={11} fill={GOLD_DARK} /> : <Sparkles size={12} />} AI lecture
          </button>
        )}
      </div>
    );
  }
  return (
    <button
      className="ailecture-topic"
      onClick={() => onPlay(v.code)}
      style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", border: "none", borderTop: `1px solid #F1EFE9`, background: T.card, cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
    >
      <div style={{ position: "relative", width: 96, aspectRatio: "16 / 9", borderRadius: 7, overflow: "hidden", flexShrink: 0, background: INK }}>
        {v.poster && <img src={v.poster} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />}
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: 26, height: 26, borderRadius: "50%", background: "rgba(23,20,15,0.72)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Play size={12} color={T.card} fill={T.card} style={{ marginLeft: 2 }} />
          </div>
        </div>
        {v.durationSec ? <span style={{ position: "absolute", right: 4, bottom: 4, fontSize: 9.5, fontWeight: 700, color: T.card, background: "rgba(23,20,15,0.78)", borderRadius: 3, padding: "0 4px" }}>{fmt(v.durationSec)}</span> : null}
        {progress > 0 && (
          <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 3, background: "rgba(255,255,255,0.35)" }}>
            <div style={{ width: `${progress * 100}%`, height: "100%", background: progress === 1 ? "#4CAF7A" : GOLD }} />
          </div>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: GOLD_DARK, letterSpacing: "0.03em" }}>
          TOPIC {label}
          {progress === 1 && <span style={{ color: GREEN, marginLeft: 6, display: "inline-flex", alignItems: "center", gap: 3, verticalAlign: "middle" }}><CheckCircle2 size={11} /> Watched</span>}
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, color: TEXT, lineHeight: 1.35 }}>{topic.title}</div>
      </div>
    </button>
  );
}
