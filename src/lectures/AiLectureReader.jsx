import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Play, Pause, Loader2, Sparkles, Lock, MessageSquare } from "lucide-react";
import { T } from "../theme.js";
import { Button, Card } from "../ui/kit.jsx";
import { authHeaders } from "../apiAuth.js";
import { lectureSections } from "../../lib/lecture.js";

// An AI lecture for one topic with no video yet (AI_COST_PLAN_SPEC.md §4). The script comes
// from /api/lecture: from the library when another student already has it (free), or written
// now (counts 1 lecture, then saved for everyone). Narration is iBuddie Voice — our own voice
// service via /api/text-to-speech, the browser's voice if that fails — read paragraph by
// paragraph with the current one highlighted.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };

function sentenceChunks(text, max = 220) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks = [];
  let cur = "";
  for (const s of sentences) {
    const next = cur ? `${cur} ${s}` : s;
    if (next.length > max && cur) {
      chunks.push(cur);
      cur = s;
    } else cur = next;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

async function fetchSpeech(text) {
  const res = await fetch("/api/text-to-speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, languageCode: "en-IN" }),
  });
  if (!res.ok) throw new Error("voice unavailable");
  return res.blob();
}

function browserSay(text, run) {
  return new Promise((resolve) => {
    if (!window.speechSynthesis || run.stopped) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-IN";
    u.rate = 0.95;
    u.onend = resolve;
    u.onerror = resolve;
    window.speechSynthesis.speak(u);
  });
}

function playBlob(blob, run) {
  return new Promise((resolve) => {
    if (run.stopped) return resolve();
    const url = URL.createObjectURL(blob);
    const a = new Audio(url);
    run.audio = a;
    const done = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    a.onended = done;
    a.onerror = done;
    a.play().catch(done);
  });
}

// { code, title, chapter, cached, lectureLeft, onBack, onWritten, onRefusal, onUpgrade, onAsk }
export default function AiLectureReader({ code, title, chapter, cached, lectureLeft, onBack, onWritten, onRefusal, onUpgrade, onAsk }) {
  const [status, setStatus] = useState(cached ? "loading" : lectureLeft > 0 ? "confirm" : "locked"); // confirm | locked | loading | writing | ready | error
  const [script, setScript] = useState("");
  const [current, setCurrent] = useState(-1); // paragraph being read aloud
  const [playing, setPlaying] = useState(false);
  const runRef = useRef(null);

  const sections = useMemo(() => lectureSections(script), [script]);
  const paragraphs = useMemo(() => sections.flatMap((s) => [...(s.heading ? [s.heading] : []), ...s.paragraphs]), [sections]);

  async function load() {
    setStatus(cached ? "loading" : "writing");
    setScript("");
    try {
      const res = await fetch("/api/lecture", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ code }),
      });
      if (await onRefusal(res)) {
        setStatus(cached ? "error" : "confirm");
        return;
      }
      if (!res.ok || !res.body) throw new Error(`lecture ${res.status}`);
      const fresh = res.headers.get("X-Lecture-Source") === "new";
      if (fresh) setStatus("writing");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        setScript(text);
      }
      setStatus("ready");
      onWritten?.(code, fresh);
    } catch (e) {
      console.error("AI lecture failed:", e);
      setStatus("error");
    }
  }

  useEffect(() => {
    if (cached) load();
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  function stop() {
    if (runRef.current) {
      runRef.current.stopped = true;
      runRef.current.audio?.pause();
    }
    window.speechSynthesis?.cancel();
    setPlaying(false);
  }

  async function play(from = 0) {
    stop();
    const run = { stopped: false, audio: null };
    runRef.current = run;
    setPlaying(true);
    let next = null;
    for (let i = Math.max(0, from); i < paragraphs.length && !run.stopped; i++) {
      setCurrent(i);
      const chunks = sentenceChunks(paragraphs[i]);
      const blobs = next || chunks.map((c) => fetchSpeech(c).catch(() => null));
      // Start fetching the next paragraph while this one plays.
      next = i + 1 < paragraphs.length ? sentenceChunks(paragraphs[i + 1]).map((c) => fetchSpeech(c).catch(() => null)) : null;
      for (let k = 0; k < chunks.length && !run.stopped; k++) {
        const blob = await blobs[k];
        if (blob) await playBlob(blob, run);
        else await browserSay(chunks[k], run);
      }
    }
    if (!run.stopped) {
      setPlaying(false);
      setCurrent(-1);
    }
  }

  let p = -1; // paragraph counter while rendering, to match `current`
  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
      <button onClick={() => { stop(); onBack(); }} aria-label="Back to topics" style={{ width: 40, height: 40, borderRadius: 12, border: `1px solid ${T.rule}`, background: T.card, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <ArrowLeft size={18} color={T.ink} />
      </button>
      <div style={{ minWidth: 0 }}>
        <div style={label}>AI lecture · {chapter}</div>
        <div style={{ fontSize: 18, fontWeight: 700, color: T.ink, lineHeight: "24px" }}>{title}</div>
      </div>
    </div>
  );

  if (status === "confirm" || status === "locked") {
    return (
      <div style={{ maxWidth: 680, width: "100%", margin: "0 auto" }}>
        {header}
        <Card style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            {status === "locked" ? <Lock size={16} color={T.ink3} /> : <Sparkles size={16} color={T.goldDark} />}
            <div style={{ fontSize: 15, fontWeight: 600, color: T.ink }}>{status === "locked" ? "AI lectures come with Pro and Elite" : "No lecture for this topic yet"}</div>
          </div>
          <div style={{ fontSize: 13.5, lineHeight: "20px", color: T.ink2, marginBottom: 16 }}>
            {status === "locked"
              ? "iBuddie can write and narrate a seven-minute lecture on any topic that doesn't have a video yet. Once a lecture exists, every student can play it free."
              : `iBuddie will write and narrate a seven-minute lecture on this topic. It uses 1 of your ${lectureLeft} AI lecture${lectureLeft === 1 ? "" : "s"} left this month, and every student after you gets it free.`}
          </div>
          {status === "locked"
            ? <Button onClick={() => onUpgrade?.()}>See plans</Button>
            : <Button onClick={load}><Sparkles size={15} /> Write the lecture</Button>}
        </Card>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 680, width: "100%", margin: "0 auto" }}>
      {header}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
        <Button onClick={() => (playing ? stop() : play(current >= 0 ? current : 0))} disabled={status !== "ready" || !paragraphs.length}>
          {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? "Pause" : current > 0 ? "Resume" : "Listen"}
        </Button>
        {onAsk && status === "ready" && (
          <Button variant="secondary" onClick={() => { stop(); onAsk(`I just listened to the iBuddie lecture on "${title}" (${chapter}). I have a doubt: `); }}>
            <MessageSquare size={15} /> Ask a doubt
          </Button>
        )}
        {(status === "loading" || status === "writing") && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: T.ink3 }}>
            <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> {status === "writing" ? "Writing your lecture — about a minute…" : "Opening the lecture…"}
          </span>
        )}
      </div>

      {status === "error" && (
        <Card style={{ padding: 16, marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, color: T.ink2, marginBottom: 10 }}>The lecture didn't load. Nothing was used up — try again.</div>
          <Button variant="secondary" onClick={load}>Try again</Button>
        </Card>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {sections.map((s, si) => (
          <div key={si} style={{ marginBottom: 10 }}>
            {s.heading && (() => {
              p++;
              const idx = p;
              return <h2 onClick={() => status === "ready" && play(idx)} style={{ fontSize: 15.5, fontWeight: 700, color: T.ink, margin: "12px 0 6px", cursor: status === "ready" ? "pointer" : "default", background: current === idx ? T.goldSoft : "transparent", borderRadius: 6, padding: "2px 4px" }}>{s.heading}</h2>;
            })()}
            {s.paragraphs.map((para, pi) => {
              p++;
              const idx = p;
              return (
                <p
                  key={pi}
                  onClick={() => status === "ready" && play(idx)}
                  style={{ fontSize: 14.5, lineHeight: "23px", color: T.ink2, margin: "0 0 8px", whiteSpace: "pre-wrap", cursor: status === "ready" ? "pointer" : "default", background: current === idx ? T.goldSoft : "transparent", borderRadius: 6, padding: "2px 4px" }}
                >
                  {para}
                </p>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
