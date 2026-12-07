import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Upload, RefreshCw, Loader2, Play, Trash2, ChevronDown, ChevronRight, Check, X, Film, Smartphone, Monitor,
  Search, TriangleAlert, CircleCheck, Copy,
} from "lucide-react";
import { TOPIC_MAP } from "../data/topicMap.js";
import { topicCode, topicInfo, SUBJECT_CODES } from "../../lib/lessonVideos.js";
import { INK, INK_SOFT, INK_LINE, TEXT, MUTED, BORDER, PAPER, GREEN, RED, RED_SOFT, RED_LINE, GOLD, BAR, panel, input } from "../college/theme.js";
import { Button, ErrorNote, Modal } from "../college/ui.jsx";
import { callAdmin, fmtBytes, fmtDuration } from "./api.js";
import { prepareFile, uploadLesson, CORS_HELP } from "./uploader.js";

// Video lessons: every topic of the Karnataka PUC topic map (src/data/topicMap.js) with its
// upload status, bulk drag-and-drop upload (files are matched to topics by name), per-topic
// upload, preview and delete. Students see these in AI Lecture.

const SUBJECTS = ["Physics", "Chemistry", "Mathematics", "Biology"];
const SUBJECT_COLOR = { Physics: "#2F6FE4", Chemistry: "#1E9E5A", Mathematics: "#7A5AF5", Biology: "#E5483D" };
const FREE_STORAGE_BYTES = 10 * 1024 ** 3;
const FILTERS = [
  { key: "all", label: "All topics" },
  { key: "missing", label: "Missing video" },
  { key: "done", label: "Has video" },
  { key: "noPhone", label: "No phone version" },
];

const corsRule = (origin) => JSON.stringify([{
  AllowedOrigins: [...new Set(["https://admin.ibuddie.in", "https://ai.ibuddie.in", "http://localhost:3000", "http://localhost:5173", origin])],
  AllowedMethods: ["PUT", "GET", "HEAD"],
  AllowedHeaders: ["content-type"],
  ExposeHeaders: ["ETag"],
  MaxAgeSeconds: 3600,
}], null, 2);

function topicsFor(subject) {
  return ["1st", "2nd"].reduce((a, y) => a + TOPIC_MAP[subject][y].reduce((b, c) => b + c.topics.length, 0), 0);
}

function Bar({ value, total, color = BAR, height = 6 }) {
  const pct = total ? Math.min(100, (value / total) * 100) : 0;
  return (
    <div style={{ height, background: PAPER, borderRadius: height, overflow: "hidden" }}>
      <div style={{ width: `${pct}%`, minWidth: value ? 3 : 0, height: "100%", background: color, borderRadius: height }} />
    </div>
  );
}

function Chip({ children, tone = "muted", title }) {
  const tones = {
    ok: { color: GREEN, background: "#EDF7F0", border: "#CBE7D5" },
    muted: { color: MUTED, background: PAPER, border: BORDER },
    warn: { color: GOLD, background: "#FDF6E7", border: "#F0DDB0" },
    bad: { color: RED, background: RED_SOFT, border: RED_LINE },
    ink: { color: INK, background: INK_SOFT, border: INK_LINE },
  }[tone];
  return (
    <span title={title} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11.5, fontWeight: 600, padding: "3px 8px", borderRadius: 999, color: tones.color, background: tones.background, border: `1px solid ${tones.border}`, whiteSpace: "nowrap" }}>
      {children}
    </span>
  );
}

function CorsSetup({ onClose }) {
  const rule = corsRule(window.location.origin);
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ ...panel, borderColor: "#F0DDB0", background: "#FFFCF4", marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <TriangleAlert size={18} color={GOLD} style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>One-time setup: allow uploads to the R2 bucket</div>
          <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.6, marginTop: 4 }}>
            Browsers upload videos straight to Cloudflare R2. In the Cloudflare dashboard open <b>R2 → your bucket → Settings → CORS policy → Add CORS policy</b>, paste this, and save. Uploads work a few seconds later.
          </div>
          <pre style={{ background: "#FFFFFF", border: `1px solid ${BORDER}`, borderRadius: 10, padding: 12, fontSize: 11.5, overflow: "auto", margin: "10px 0 8px" }}>{rule}</pre>
          <div style={{ display: "flex", gap: 8 }}>
            <Button small variant="secondary" onClick={() => { navigator.clipboard?.writeText(rule); setCopied(true); }}>{copied ? <Check size={13} /> : <Copy size={13} />} {copied ? "Copied" : "Copy rule"}</Button>
            <Button small variant="ghost" onClick={onClose}>Hide</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function QueueRow({ item, state, onRemove, busy }) {
  const info = item.code ? topicInfo(item.code) : null;
  const status = state?.status;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 10, padding: "10px 0", borderTop: `1px solid ${BORDER}`, alignItems: "center" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {item.code && <span style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 12, fontWeight: 700, color: INK }}>{item.code}</span>}
          <span style={{ fontSize: 13, fontWeight: 600, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>{info?.title || item.file.name}</span>
          <Chip tone="ink">{item.variant === "portrait" ? <Smartphone size={11} /> : <Monitor size={11} />}{item.variant === "portrait" ? "Phone" : "Wide"}</Chip>
        </div>
        <div style={{ fontSize: 11.5, color: MUTED, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {item.file.name} · {fmtBytes(item.file.size)}
          {item.meta?.durationSec ? ` · ${fmtDuration(item.meta.durationSec)}` : ""}
          {item.meta?.width ? ` · ${item.meta.width}×${item.meta.height}` : ""}
        </div>
        {item.error ? (
          <div style={{ fontSize: 12, color: RED, marginTop: 4 }}>{item.error}</div>
        ) : state?.error ? (
          <div style={{ fontSize: 12, color: RED, marginTop: 4 }}>{state.error}</div>
        ) : item.check ? (
          <div style={{ fontSize: 11.5, color: item.check.level === "warn" ? GOLD : MUTED, marginTop: 4 }}>{item.check.text}</div>
        ) : null}
        {status === "uploading" && <div style={{ marginTop: 6 }}><Bar value={state.progress || 0} total={1} color={INK} /></div>}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        {status === "uploading" && <span style={{ fontSize: 12, color: INK, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{Math.round((state.progress || 0) * 100)}%</span>}
        {status === "done" && <Chip tone="ok"><CircleCheck size={12} /> Uploaded</Chip>}
        {status !== "uploading" && status !== "done" && !busy && <X size={16} color={MUTED} style={{ cursor: "pointer" }} onClick={onRemove} aria-label="Remove from queue" />}
      </div>
    </div>
  );
}

function TopicRow({ code, title, lesson, onUpload, onPreview, onDelete }) {
  const land = lesson?.variants?.landscape;
  const port = lesson?.variants?.portrait;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "64px minmax(0, 1fr) auto", gap: 12, alignItems: "center", padding: "9px 0", borderTop: `1px solid ${BORDER}` }}>
      <div style={{ width: 64, height: 36, borderRadius: 7, background: lesson ? "#111" : PAPER, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", border: lesson ? "none" : `1px dashed ${BORDER}` }}>
        {lesson?.poster ? <img src={lesson.poster} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Film size={14} color={lesson ? "#FFF" : MUTED} />}
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
          <span style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5, fontWeight: 700, color: MUTED, flexShrink: 0 }}>{code}</span>
          <span style={{ fontSize: 13, color: TEXT, fontWeight: lesson ? 600 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={title}>{title}</span>
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 5, flexWrap: "wrap" }}>
          {land ? <Chip tone="ok" title={`${land.width}×${land.height} · ${fmtBytes(land.bytes)}`}><Monitor size={11} /> Wide · {fmtDuration(land.durationSec)}</Chip> : <Chip><Monitor size={11} /> No wide video</Chip>}
          {port ? <Chip tone="ok" title={`${port.width}×${port.height} · ${fmtBytes(port.bytes)}`}><Smartphone size={11} /> Phone · {fmtDuration(port.durationSec)}</Chip> : lesson ? <Chip tone="warn"><Smartphone size={11} /> No phone version</Chip> : null}
        </div>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {lesson && <Button small variant="secondary" onClick={onPreview}><Play size={12} /> Preview</Button>}
        <Button small variant={lesson ? "secondary" : "primary"} onClick={onUpload}><Upload size={12} /> {lesson ? "Replace" : "Upload"}</Button>
        {lesson && <Button small variant="danger" onClick={onDelete} style={{ padding: "6px 8px" }}><Trash2 size={12} /></Button>}
      </div>
    </div>
  );
}

function PreviewModal({ code, lesson, onClose }) {
  const [variant, setVariant] = useState(lesson.variants.landscape ? "landscape" : "portrait");
  const [url, setUrl] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setUrl(null);
    callAdmin("video-preview", { code, variant }).then((r) => live && setUrl(r.url)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [code, variant]);
  const info = topicInfo(code);
  return (
    <Modal title={`${code} · ${info?.title || ""}`} onClose={onClose} width={variant === "portrait" ? 420 : 760}>
      {lesson.variants.landscape && lesson.variants.portrait && (
        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          {["landscape", "portrait"].map((v) => (
            <Button key={v} small variant={variant === v ? "primary" : "secondary"} onClick={() => setVariant(v)}>{v === "portrait" ? <Smartphone size={12} /> : <Monitor size={12} />}{v === "portrait" ? "Phone" : "Wide"}</Button>
          ))}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      <div style={{ background: "#000", borderRadius: 12, overflow: "hidden", aspectRatio: variant === "portrait" ? "9 / 16" : "16 / 9", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {url ? <video key={url} src={url} controls autoPlay playsInline style={{ width: "100%", height: "100%" }} /> : !error && <Loader2 size={22} color="#FFF" className="spin" />}
      </div>
      <div style={{ fontSize: 12, color: MUTED, marginTop: 8 }}>Shown in AI Lecture under chapter {info?.chapterNo}, {info?.chapter}</div>
    </Modal>
  );
}

function DeleteModal({ code, lesson, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const both = lesson.variants.landscape && lesson.variants.portrait;
  async function remove(variant) {
    setBusy(true);
    setError("");
    try {
      await callAdmin("video-delete", { code, variant });
      onDone();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`Delete ${code}?`} onClose={onClose} width={440}>
      <div style={{ fontSize: 13, color: TEXT, lineHeight: 1.6, marginBottom: 14 }}>
        Students will stop seeing {both ? "the version you delete" : "this video"} in AI Lecture right away. The file is removed from storage and can't be recovered — you'd need to upload it again.
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        {both && <Button variant="danger" disabled={busy} onClick={() => remove("portrait")}>Delete phone version</Button>}
        {both && <Button variant="danger" disabled={busy} onClick={() => remove("landscape")}>Delete wide version</Button>}
        <Button variant="danger" disabled={busy} onClick={() => remove()} style={{ background: RED, color: "#FFF", borderColor: RED }}>
          {busy && <Loader2 size={13} className="spin" />} {both ? "Delete both" : "Delete video"}
        </Button>
      </div>
    </Modal>
  );
}

export default function VideoLibrary({ isMobile }) {
  const [lessons, setLessons] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [subject, setSubject] = useState("Physics");
  const [year, setYear] = useState("1st");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(() => new Set());
  const [queue, setQueue] = useState([]);
  const [states, setStates] = useState({});
  const [preparing, setPreparing] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [showCors, setShowCors] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const pickRef = useRef(null);
  const rowPickRef = useRef(null);
  const rowCode = useRef(null);
  const queueRef = useRef(null);

  const load = useCallback(async () => {
    setLoadError("");
    try {
      const r = await callAdmin("videos");
      setLessons(Object.fromEntries(r.lessons.map((l) => [l.code, l])));
    } catch (e) {
      setLoadError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const catalog = useMemo(() => lessons || {}, [lessons]);
  const all = Object.values(catalog);
  const totalBytes = all.reduce((a, l) => a + Object.values(l.variants).reduce((b, v) => b + (v.bytes || 0), 0), 0);
  const doneIn = (s) => all.filter((l) => l.code.startsWith(SUBJECT_CODES[s])).length;

  const q = query.trim().toLowerCase();
  const chapters = TOPIC_MAP[subject][year].map((ch, ci) => {
    const topics = ch.topics.map((title, ti) => ({ code: topicCode(subject, year, ci + 1, ti + 1), title }))
      .filter((t) => {
        const l = catalog[t.code];
        if (filter === "missing" && l) return false;
        if (filter === "done" && !l) return false;
        if (filter === "noPhone" && (!l || l.variants.portrait)) return false;
        return !q || t.title.toLowerCase().includes(q) || t.code.toLowerCase().includes(q) || ch.name.toLowerCase().includes(q);
      });
    const done = ch.topics.filter((_, ti) => catalog[topicCode(subject, year, ci + 1, ti + 1)]).length;
    return { no: ci + 1, name: ch.name, app: ch.app, total: ch.topics.length, done, topics };
  }).filter((c) => c.topics.length);
  const autoOpen = Boolean(q) || filter !== "all";

  async function addFiles(files, code = null) {
    const list = [...files].filter((f) => /\.(mp4|m4v|mov)$/i.test(f.name) || f.type.startsWith("video/"));
    if (!list.length) return;
    setPreparing((n) => n + list.length);
    for (const f of list) {
      const item = await prepareFile(f, code);
      setQueue((qu) => [...qu.filter((x) => x.id !== item.id && !(x.code === item.code && x.variant === item.variant && !states[x.id])), item]);
      setPreparing((n) => n - 1);
    }
    setTimeout(() => queueRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  const ready = queue.filter((i) => !i.error && states[i.id]?.status !== "done");

  async function uploadAll() {
    setUploading(true);
    // Landscape first, so a lesson's thumbnail comes from the wide cut when both are queued.
    const order = [...ready].sort((a, b) => a.code.localeCompare(b.code) || (a.variant === "landscape" ? -1 : 1));
    const posterSet = new Set(Object.values(catalog).filter((l) => l.poster).map((l) => l.code));
    for (const item of order) {
      setStates((s) => ({ ...s, [item.id]: { status: "uploading", progress: 0 } }));
      try {
        await uploadLesson(item.code, { [item.variant]: item }, {
          hasPoster: posterSet.has(item.code),
          onProgress: (p) => setStates((s) => ({ ...s, [item.id]: { status: "uploading", progress: p } })),
        });
        posterSet.add(item.code);
        setStates((s) => ({ ...s, [item.id]: { status: "done" } }));
      } catch (e) {
        if (e.message === CORS_HELP) setShowCors(true);
        setStates((s) => ({ ...s, [item.id]: { status: "error", error: e.message } }));
        if (e.message === CORS_HELP) break; // every other file would fail the same way
      }
    }
    setUploading(false);
    load();
  }

  function clearDone() {
    setQueue((qu) => qu.filter((i) => states[i.id]?.status !== "done"));
  }

  const toggle = (no) => setOpen((s) => {
    const n = new Set(s);
    if (n.has(no)) n.delete(no);
    else n.add(no);
    return n;
  });

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
      style={{ position: "relative" }}
    >
      <input ref={pickRef} type="file" accept="video/mp4,video/quicktime,.mp4,.m4v,.mov" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      <input ref={rowPickRef} type="file" accept="video/mp4,video/quicktime,.mp4,.m4v,.mov" multiple hidden onChange={(e) => { addFiles(e.target.files, rowCode.current); e.target.value = ""; }} />

      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>Video lessons</div>
          <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>
            {lessons ? `${all.length} of 804 topics have a video · ${fmtBytes(totalBytes)} of 10 GB free storage used (${Math.round((totalBytes / FREE_STORAGE_BYTES) * 100)}%)` : "Loading…"}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="secondary" onClick={() => setShowCors((v) => !v)}>Upload setup</Button>
          <Button variant="secondary" onClick={load}><RefreshCw size={14} /> Refresh</Button>
          <Button onClick={() => pickRef.current?.click()}><Upload size={14} /> Upload videos</Button>
        </div>
      </div>

      {showCors && <CorsSetup onClose={() => setShowCors(false)} />}
      <ErrorNote>{loadError}</ErrorNote>

      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        {SUBJECTS.map((s) => {
          const total = topicsFor(s);
          const done = doneIn(s);
          const active = s === subject;
          return (
            <button key={s} onClick={() => setSubject(s)} style={{ ...panel, padding: 16, textAlign: "left", cursor: "pointer", fontFamily: "inherit", borderColor: active ? SUBJECT_COLOR[s] : BORDER, boxShadow: active ? `0 0 0 1px ${SUBJECT_COLOR[s]}` : "none" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>{s}</span>
                <span style={{ fontSize: 12, color: MUTED, fontVariantNumeric: "tabular-nums" }}>{done}/{total}</span>
              </div>
              <div style={{ marginTop: 10 }}><Bar value={done} total={total} color={SUBJECT_COLOR[s]} /></div>
            </button>
          );
        })}
      </div>

      <div
        onClick={() => pickRef.current?.click()}
        style={{ border: `2px dashed ${dragging ? INK : INK_LINE}`, background: dragging ? INK_SOFT : "#FFFFFF", borderRadius: 16, padding: "18px 16px", textAlign: "center", cursor: "pointer", marginBottom: 16 }}
      >
        <Upload size={20} color={INK} />
        <div style={{ fontSize: 14, fontWeight: 700, color: TEXT, marginTop: 6 }}>Drop lesson videos here</div>
        <div style={{ fontSize: 12.5, color: MUTED, marginTop: 4, lineHeight: 1.5 }}>
          Name files with the topic ID, like <code>PHY1-04.05 Newton's Third Law.mp4</code>. Several at once is fine. Tall videos are saved as the phone version.
        </div>
      </div>

      {(queue.length > 0 || preparing > 0) && (
        <div ref={queueRef} style={{ ...panel, marginBottom: 16 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>
              Upload queue {preparing > 0 && <span style={{ fontSize: 12, color: MUTED, fontWeight: 500 }}> · checking {preparing} file{preparing > 1 ? "s" : ""}…</span>}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {queue.some((i) => states[i.id]?.status === "done") && !uploading && <Button small variant="ghost" onClick={clearDone}>Clear uploaded</Button>}
              <Button small disabled={!ready.length || uploading || preparing > 0} onClick={uploadAll}>
                {uploading ? <Loader2 size={13} className="spin" /> : <Upload size={13} />}
                {uploading ? "Uploading…" : `Upload ${ready.length || ""} video${ready.length === 1 ? "" : "s"}`}
              </Button>
            </div>
          </div>
          {queue.map((item) => (
            <QueueRow key={item.id} item={item} state={states[item.id]} busy={uploading} onRemove={() => setQueue((qu) => qu.filter((x) => x.id !== item.id))} />
          ))}
        </div>
      )}

      <div style={{ ...panel }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}>
          <div style={{ display: "flex", background: PAPER, borderRadius: 10, padding: 3 }}>
            {["1st", "2nd"].map((y) => (
              <button key={y} onClick={() => setYear(y)} style={{ border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 600, padding: "7px 14px", borderRadius: 8, background: year === y ? "#FFFFFF" : "transparent", color: year === y ? TEXT : MUTED, boxShadow: year === y ? "0 1px 3px rgba(0,0,0,0.08)" : "none" }}>{y} PUC</button>
            ))}
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ ...input, width: "auto", padding: "8px 10px" }}>
            {FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
          <div style={{ position: "relative", flex: 1, minWidth: 180 }}>
            <Search size={14} color={MUTED} style={{ position: "absolute", left: 10, top: 11 }} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${subject} topics or IDs`} style={{ ...input, paddingLeft: 30 }} />
          </div>
        </div>

        {lessons === null && !loadError ? (
          <div style={{ padding: 30, textAlign: "center" }}><Loader2 size={20} color={MUTED} className="spin" /></div>
        ) : chapters.length === 0 ? (
          <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: MUTED }}>No topics match.</div>
        ) : chapters.map((ch) => {
          const isOpen = autoOpen || open.has(ch.no);
          return (
            <div key={ch.no} style={{ borderTop: `1px solid ${BORDER}` }}>
              <button onClick={() => toggle(ch.no)} style={{ width: "100%", display: "grid", gridTemplateColumns: "20px minmax(0,1fr) 120px", gap: 10, alignItems: "center", padding: "13px 0", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                {isOpen ? <ChevronDown size={16} color={MUTED} /> : <ChevronRight size={16} color={MUTED} />}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ch.no}. {ch.name}</div>
                  {ch.app !== ch.name && <div style={{ fontSize: 11.5, color: MUTED, marginTop: 2 }}>In AI Lecture under "{ch.app}"</div>}
                </div>
                <div>
                  <div style={{ fontSize: 11.5, color: ch.done === ch.total ? GREEN : MUTED, textAlign: "right", marginBottom: 4, fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{ch.done}/{ch.total} videos</div>
                  <Bar value={ch.done} total={ch.total} color={SUBJECT_COLOR[subject]} height={5} />
                </div>
              </button>
              {isOpen && (
                <div style={{ paddingLeft: isMobile ? 0 : 30, paddingBottom: 8 }}>
                  {ch.topics.map((t) => (
                    <TopicRow
                      key={t.code}
                      code={t.code}
                      title={t.title}
                      lesson={catalog[t.code]}
                      onUpload={() => { rowCode.current = t.code; rowPickRef.current?.click(); }}
                      onPreview={() => setPreview(t.code)}
                      onDelete={() => setDeleting(t.code)}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {preview && catalog[preview] && <PreviewModal code={preview} lesson={catalog[preview]} onClose={() => setPreview(null)} />}
      {deleting && catalog[deleting] && <DeleteModal code={deleting} lesson={catalog[deleting]} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); load(); }} />}
    </div>
  );
}
