import { useState, useMemo, useRef } from "react";
import { Loader2, Plus, Pencil, EyeOff, RotateCcw, FileText, Mic, Trash2, Square, Search } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, panel, input, sectionTitle, fmtDate, timeAgo } from "../college/theme.js";
import { Button, ErrorNote, Modal, Field } from "../college/ui.jsx";
import { TRICKS } from "../data/tricksBank.js";
import { TOPIC_MAP } from "../data/topicMap.js";
import { trickProblems, cleanTrick, mergeTricks, TRICK_SUBJECT_LIST, TRICK_EXAMS } from "../../lib/adminOps.js";
import { topicCode } from "../../lib/lessonVideos.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Tabs, Pill, Empty, Alert } from "./kit.jsx";

// Content: the Trick Bank, AI Lecture coverage, and the topic map.

// ---- Tricks ----------------------------------------------------------------------------

const BLANK = { id: "", subject: "Physics", chapter: "", title: "", useWhen: "", steps: [""], example: { question: "", slow: "", fast: "", answer: "" }, trap: "", practice: { question: "", options: ["", "", "", ""], answer: 0, explain: "" }, saves: "", exams: ["NEET", "JEE", "KCET", "Boards"] };

function TrickEditor({ trick, isNew, onClose, onSaved }) {
  const [t, setT] = useState(() => JSON.parse(JSON.stringify(trick || BLANK)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);
  const problems = trickProblems(cleanTrick(t));
  const set = (path, value) => setT((x) => {
    const y = JSON.parse(JSON.stringify(x));
    let o = y;
    for (const k of path.slice(0, -1)) o = o[k];
    o[path.at(-1)] = value;
    return y;
  });
  const text = (path, props = {}) => {
    const value = path.reduce((o, k) => o?.[k], t) ?? "";
    const Tag = props.rows ? "textarea" : "input";
    return <Tag value={value} onChange={(e) => set(path, e.target.value)} rows={props.rows} placeholder={props.placeholder} disabled={props.disabled} style={{ ...input, resize: "vertical" }} />;
  };
  async function save() {
    setTried(true);
    if (problems.length) return;
    setBusy(true);
    setError("");
    try {
      await callAdmin("trick-save", { trick: cleanTrick(t), isNew });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={isNew ? "New trick" : `Edit: ${trick.title}`} onClose={onClose} width={720}>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="ID" hint={isNew ? "lowercase-with-dashes, e.g. phy-lens-power" : "can't be changed"}>{text(["id"], { disabled: !isNew })}</Field>
        <Field label="Subject"><select value={t.subject} onChange={(e) => set(["subject"], e.target.value)} style={input}>{TRICK_SUBJECT_LIST.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Chapter">{text(["chapter"])}</Field>
        <Field label="Saves (time)" hint="e.g. ~40 s">{text(["saves"])}</Field>
      </div>
      <Field label="Title">{text(["title"])}</Field>
      <Field label="Use it when">{text(["useWhen"], { rows: 2 })}</Field>
      <Field label="Steps" hint="one step per line; ^ before a letter/digit/( makes a superscript">
        <textarea value={t.steps.join("\n")} onChange={(e) => set(["steps"], e.target.value.split("\n"))} rows={4} style={{ ...input, resize: "vertical" }} />
      </Field>
      <div style={sectionTitle}>Worked example</div>
      <Field label="Question">{text(["example", "question"], { rows: 2 })}</Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="Slow way">{text(["example", "slow"], { rows: 3 })}</Field>
        <Field label="Fast way">{text(["example", "fast"], { rows: 3 })}</Field>
      </div>
      <Field label="Answer">{text(["example", "answer"])}</Field>
      <Field label="Trap to avoid">{text(["trap"], { rows: 2 })}</Field>
      <div style={sectionTitle}>Practice question</div>
      <Field label="Question">{text(["practice", "question"], { rows: 2 })}</Field>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
          <input type="radio" name="answer" checked={t.practice.answer === i} onChange={() => set(["practice", "answer"], i)} title="Correct answer" />
          <input value={t.practice.options[i] || ""} onChange={(e) => set(["practice", "options", i], e.target.value)} placeholder={`Option ${"ABCD"[i]}${t.practice.answer === i ? " (correct)" : ""}`} style={input} />
        </div>
      ))}
      <Field label="Explanation">{text(["practice", "explain"], { rows: 2 })}</Field>
      <Field label="Exams">
        <div style={{ display: "flex", gap: 14 }}>
          {TRICK_EXAMS.map((e) => (
            <label key={e} style={{ fontSize: 13, display: "flex", gap: 5, alignItems: "center" }}>
              <input type="checkbox" checked={t.exams.includes(e)} onChange={(ev) => set(["exams"], ev.target.checked ? [...t.exams, e] : t.exams.filter((x) => x !== e))} /> {e}
            </label>
          ))}
        </div>
      </Field>
      {tried && problems.length > 0 && <Alert tone="gold">Fix these first: {problems.join("; ")}.</Alert>}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 12, color: MUTED }}>Students see changes within ~5 minutes.</span>
        <div style={{ display: "flex", gap: 8 }}>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy && <Loader2 size={14} className="spin" />} Save</Button>
        </div>
      </div>
    </Modal>
  );
}

function TricksTab({ isMobile }) {
  const { data, error, reload } = useAdminData("tricks");
  const [subject, setSubject] = useState("All");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(null); // { trick, isNew }
  const overrides = useMemo(() => data?.overrides || {}, [data]);
  const builtIn = useMemo(() => new Set(TRICKS.map((t) => t.id)), []);
  const all = useMemo(() => {
    const live = mergeTricks(TRICKS, overrides);
    const hidden = TRICKS.filter((t) => overrides[t.id]?.deleted);
    return [...live, ...hidden.map((t) => ({ ...t, hidden: true }))];
  }, [overrides]);
  const shown = all.filter((t) => (subject === "All" || t.subject === subject) && (!query || `${t.title} ${t.chapter} ${t.id}`.toLowerCase().includes(query.toLowerCase())));
  const state = (t) => (t.hidden ? "hidden" : !builtIn.has(t.id) ? "added" : overrides[t.id] ? "edited" : "built-in");

  async function act(action, t) {
    const msg = action === "trick-delete" ? `Hide "${t.title}" from students? You can bring it back later.` : builtIn.has(t.id) ? `Undo your edits to "${t.title}" and go back to the original?` : `Remove "${t.title}" for good?`;
    if (!window.confirm(msg)) return;
    try {
      await callAdmin(action, { id: t.id });
      reload();
    } catch (e) {
      alert(e.message);
    }
  }

  if (!data) return <Loading error={error} />;
  return (
    <div style={panel}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ ...input, width: "auto" }}>{["All", ...TRICK_SUBJECT_LIST].map((s) => <option key={s}>{s}</option>)}</select>
        <div style={{ position: "relative", flex: 1, minWidth: 180 }}>
          <Search size={14} color={MUTED} style={{ position: "absolute", left: 10, top: 11 }} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tricks" style={{ ...input, paddingLeft: 30 }} />
        </div>
        <Button onClick={() => setEditing({ trick: null, isNew: true })}><Plus size={14} /> New trick</Button>
      </div>
      <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>{all.filter((t) => !t.hidden).length} tricks live · {Object.keys(overrides).length} changed from the built-in bank{data.updatedAt ? ` · last change ${timeAgo(data.updatedAt)}` : ""}</div>
      {shown.map((t) => {
        const s = state(t);
        return (
          <div key={t.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 0", borderTop: `1px solid ${BORDER}`, opacity: t.hidden ? 0.55 : 1 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</div>
              <div style={{ fontSize: 11.5, color: MUTED }}>{t.subject} · {t.chapter}{isMobile ? "" : ` · ${t.exams.join(", ")}`}</div>
            </div>
            {s !== "built-in" && <Pill tone={s === "hidden" ? "grey" : s === "added" ? "green" : "gold"}>{s}</Pill>}
            {!t.hidden && <Button small variant="secondary" onClick={() => setEditing({ trick: t, isNew: false })}><Pencil size={12} /></Button>}
            {!t.hidden && <Button small variant="ghost" onClick={() => act("trick-delete", t)} title="Hide"><EyeOff size={13} /></Button>}
            {(s === "edited" || s === "hidden" || s === "added") && <Button small variant="ghost" onClick={() => act("trick-reset", t)}>{s === "added" ? <Trash2 size={13} /> : <RotateCcw size={13} />}</Button>}
          </div>
        );
      })}
      {!shown.length && <Empty>No tricks match.</Empty>}
      {editing && <TrickEditor {...editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

// ---- AI lectures -----------------------------------------------------------------------

const SCRIPT_USD = 0.11; // ≈ 700 in + 11,000 out Sonnet tokens

function DraftViewer({ job, onClose }) {
  const { data, error } = useAdminData("lecture-draft", job);
  return (
    <Modal title={`Draft: ${job.topic} (${job.exam})`} onClose={onClose} width={720}>
      {!data ? <Loading error={error} /> : data.segments.map((s) => (
        <div key={s.id} style={{ padding: "10px 0", borderTop: `1px solid ${BORDER}` }}>
          <div style={{ fontWeight: 700, fontSize: 13.5, color: TEXT }}>{s.id}. {s.title}</div>
          <ul style={{ margin: "4px 0 6px 18px", padding: 0, fontSize: 12.5, color: TEXT }}>{s.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
          <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.5 }}>{s.narration}</div>
          {s.checkpoint && <div style={{ fontSize: 12, color: TEXT, marginTop: 6, background: PAPER, borderRadius: 8, padding: "6px 10px" }}>Check: {s.checkpoint.question} → <b>{s.checkpoint.options?.[s.checkpoint.correctIndex]}</b></div>}
        </div>
      ))}
    </Modal>
  );
}

function LecturesTab() {
  const [exam, setExam] = useState("NEET");
  const { data, error, busy, reload } = useAdminData("lecture-status");
  const [working, setWorking] = useState({}); // key → "script" | "audio"
  const [queue, setQueue] = useState(null); // { done, total, current }
  const stopRef = useRef(false);
  const [viewing, setViewing] = useState(null);
  const [errors, setErrors] = useState({});
  const keyOf = (j) => `${j.exam}|${j.subject}|${j.topic}`;

  async function run(action, job) {
    const k = keyOf(job);
    setWorking((w) => ({ ...w, [k]: action }));
    setErrors((e) => ({ ...e, [k]: "" }));
    try {
      await callAdmin(action, job);
      return true;
    } catch (e) {
      setErrors((x) => ({ ...x, [k]: e.message }));
      return false;
    } finally {
      setWorking((w) => { const { [k]: _, ...rest } = w; return rest; });
    }
  }

  async function single(action, job) {
    if (action === "lecture-discard" && !window.confirm("Throw away this draft?")) return;
    await run(action, job);
    reload({ fresh: true });
  }

  async function writeAll(subject, chapters) {
    const missing = chapters.filter((c) => c.status === "missing");
    if (!missing.length) return;
    if (!window.confirm(`Write scripts for ${missing.length} ${subject} chapters (${exam})? About 2 minutes each, roughly $${(missing.length * SCRIPT_USD).toFixed(2)} in Claude usage. Keep this tab open; you can stop between chapters.`)) return;
    stopRef.current = false;
    for (let i = 0; i < missing.length; i++) {
      if (stopRef.current) break;
      setQueue({ done: i, total: missing.length, current: missing[i].topic });
      await run("lecture-script", { exam, subject, topic: missing[i].topic });
    }
    setQueue(null);
    reload({ fresh: true });
  }

  if (!data) return <Loading error={error} />;
  const examData = data.exams.find((e) => e.exam === exam);
  const all = examData.subjects.flatMap((s) => s.years.flatMap((y) => y.chapters));
  const count = (st) => all.filter((c) => c.status === st).length;

  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <Tabs value={exam} onChange={setExam} tabs={data.exams.map((e) => ({ key: e.exam, label: e.exam }))} />
        <span style={{ fontSize: 12.5, color: MUTED, marginLeft: "auto" }}>{count("ready")} live · {count("draft")} drafts · {count("missing")} missing</span>
        <Button small variant="secondary" onClick={() => reload({ fresh: true })} disabled={busy}>{busy ? <Loader2 size={13} className="spin" /> : <RotateCcw size={13} />}</Button>
      </div>
      <Alert tone="gold">
        Two steps per chapter: <b>Write script</b> (Claude Sonnet, ~2 min, ≈ ${SCRIPT_USD.toFixed(2)}) saves a draft you can read; <b>Publish</b> records the audio and makes it live for students in AI Lecture. Nothing reaches students until you publish.
      </Alert>
      {queue && (
        <div style={{ ...panel, marginBottom: 12, display: "flex", alignItems: "center", gap: 12 }}>
          <Loader2 size={16} className="spin" />
          <span style={{ flex: 1, fontSize: 13 }}>Writing {queue.done + 1} of {queue.total}: <b>{queue.current}</b></span>
          <Button small variant="secondary" onClick={() => { stopRef.current = true; }}><Square size={12} /> Stop after this one</Button>
        </div>
      )}
      {examData.subjects.map((s) => {
        const chapters = s.years.flatMap((y) => y.chapters);
        return (
          <div key={s.subject} style={{ ...panel, marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <div style={{ ...sectionTitle, marginBottom: 0 }}>{s.subject} <span style={{ color: MUTED, fontWeight: 500 }}>· {chapters.filter((c) => c.status === "ready").length}/{chapters.length} live</span></div>
              {chapters.some((c) => c.status === "missing") && <Button small variant="secondary" onClick={() => writeAll(s.subject, chapters)} disabled={!!queue}>Write all missing</Button>}
            </div>
            {s.years.map((y) => (
              <div key={y.puc}>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: MUTED, margin: "10px 0 2px" }}>{y.puc.toUpperCase()} PUC</div>
                {y.chapters.map((c) => {
                  const job = { exam, subject: s.subject, topic: c.topic };
                  const w = working[keyOf(job)];
                  const err = errors[keyOf(job)];
                  return (
                    <div key={c.topic} style={{ padding: "7px 0", borderTop: `1px solid ${BORDER}` }}>
                      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                        <span style={{ flex: 1, minWidth: 160, fontSize: 13, color: TEXT }}>{c.topic}</span>
                        {c.status === "ready" && <Pill tone="green">Live</Pill>}
                        {c.status === "draft" && <Pill tone="gold">Draft · {fmtDate(c.draftAt)}</Pill>}
                        {w ? <span style={{ fontSize: 12, color: MUTED, display: "flex", gap: 6, alignItems: "center" }}><Loader2 size={13} className="spin" />{w === "lecture-script" ? "Writing… ~2 min" : w === "lecture-audio" ? "Recording audio…" : "Working…"}</span> : (
                          <>
                            {c.status === "missing" && <Button small variant="secondary" onClick={() => single("lecture-script", job)} disabled={!!queue}><FileText size={12} /> Write script</Button>}
                            {c.status === "draft" && <>
                              <Button small variant="secondary" onClick={() => setViewing(job)}>Read</Button>
                              <Button small onClick={() => single("lecture-audio", job)}><Mic size={12} /> Publish</Button>
                              <Button small variant="ghost" onClick={() => single("lecture-discard", job)}><Trash2 size={13} /></Button>
                            </>}
                          </>
                        )}
                      </div>
                      {err && <div style={{ fontSize: 12, color: "var(--ib-red, #B23B3B)", marginTop: 4 }}>{err}</div>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        );
      })}
      {viewing && <DraftViewer job={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

// ---- Topic map -------------------------------------------------------------------------

function TopicMapTab() {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const subjects = Object.keys(TOPIC_MAP);
  const matches = q ? subjects.flatMap((s) => ["1st", "2nd"].flatMap((y) => TOPIC_MAP[s][y].flatMap((ch, ci) => ch.topics.map((t, ti) => ({ s, y, ch, t, code: topicCode(s, y, ci + 1, ti + 1) })))))
    .filter((m) => m.t.toLowerCase().includes(q) || m.ch.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q)).slice(0, 60) : [];
  return (
    <div>
      <Alert tone="gold">
        The topic map is the list of chapters and topics from your <b>Karnataka PUC Science – Chapter &amp; Topic Map</b> PDF. Video file names (like <code>PHY1-04.05</code>) point into it, so it lives in the code (<code>src/data/topicMap.js</code>) rather than being editable here: renumbering a topic would silently point uploaded videos at the wrong lesson. To change it, send the updated PDF and it gets regenerated, checked against the uploaded videos, and shipped in a normal update.
      </Alert>
      <div style={{ ...panel, marginBottom: 12 }}>
        <div style={sectionTitle}>What's in it</div>
        {subjects.map((s) => (
          <div key={s} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
            <span style={{ color: TEXT, fontWeight: 600 }}>{s}</span>
            <span style={{ color: MUTED }}>{["1st", "2nd"].map((y) => `${y} PUC: ${TOPIC_MAP[s][y].length} chapters, ${TOPIC_MAP[s][y].reduce((a, c) => a + c.topics.length, 0)} topics`).join(" · ")}</span>
          </div>
        ))}
      </div>
      <div style={panel}>
        <div style={sectionTitle}>Find a topic code</div>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a topic or chapter, e.g. projectile" style={{ ...input, marginBottom: 8 }} />
        {matches.map((m) => (
          <div key={m.code} style={{ display: "flex", gap: 10, padding: "7px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
            <code style={{ flexShrink: 0 }}>{m.code}</code>
            <span style={{ color: TEXT }}>{m.t}<div style={{ fontSize: 11.5, color: MUTED }}>{m.s} · {m.y} PUC · {m.ch.name}{m.ch.app ? ` → shows under "${m.ch.app}"` : ""}</div></span>
          </div>
        ))}
        {q && !matches.length && <Empty>No topic matches.</Empty>}
      </div>
    </div>
  );
}

export default function Content({ isMobile }) {
  const [tab, setTab] = useState("tricks");
  return (
    <div>
      <PageHeader title="Content" subtitle="Trick Bank, AI Lecture coverage and the topic map." />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: "tricks", label: "Tricks" }, { key: "lectures", label: "AI lectures" }, { key: "topics", label: "Topic map" }]} />
      {tab === "tricks" && <TricksTab isMobile={isMobile} />}
      {tab === "lectures" && <LecturesTab />}
      {tab === "topics" && <TopicMapTab />}
    </div>
  );
}
