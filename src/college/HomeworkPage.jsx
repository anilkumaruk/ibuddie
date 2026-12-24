import { useState, useEffect } from "react";
import { ClipboardList, Plus, Loader2, ArrowLeft, Trash2, Download, CheckCircle2, Clock3 } from "lucide-react";
import { callCollege } from "../collegeApi.js";
import { parseQuestionText, QUESTION_TEXT_EXAMPLE } from "../../lib/bank.js";
import { toCsv } from "../../lib/collegeStats.js";
import { HOMEWORK_COUNTS, MAX_DUE_DAYS, MAX_HOMEWORK_QUESTIONS } from "../../lib/homework.js";
import { INK, TEXT, MUTED, BORDER, PAPER, GREEN, GOLD, RED, card, panel, input, sectionTitle, fmtDate, downloadCsv } from "./theme.js";
import { Button, Field, ErrorNote, Modal, StatTile } from "./ui.jsx";

// Staff portal → Homework: teachers set a short test for a class (questions from the checked
// question bank, or typed in), students answer it in the app under My College, and the
// teacher sees who submitted, scores and which questions the class got wrong.

const LETTERS = "ABCDEF";
const DAY_MS = 86400000;

// "YYYY-MM-DD" in India for a date input.
function isoDay(ts) {
  return new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10);
}


const slug = (s) => String(s || "homework").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function DueTag({ dueAt }) {
  const now = Date.now();
  const past = now > dueAt;
  return (
    <span style={{ fontSize: 11.5, fontWeight: 600, color: past ? MUTED : dueAt - now < DAY_MS ? GOLD : GREEN, whiteSpace: "nowrap" }}>
      {past ? `Closed ${fmtDate(dueAt)}` : `Due ${fmtDate(dueAt)}`}
    </span>
  );
}

export function SetHomeworkModal({ classes, defaultClassId, onClose, reload }) {
  const [classId, setClassId] = useState(defaultClassId || classes[0]?.id || "");
  const [options, setOptions] = useState(null);
  const [subject, setSubject] = useState("");
  const [chapter, setChapter] = useState("");
  const [source, setSource] = useState("bank");
  const [count, setCount] = useState(10);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState(isoDay(Date.now() + 3 * DAY_MS));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  useEffect(() => {
    if (!classId) return undefined;
    let live = true;
    setOptions(null);
    callCollege("homeworkOptions", { classId })
      .then((o) => {
        if (!live) return;
        setOptions(o);
        setSubject(o.subjects[0]?.subject || "");
        setChapter("");
      })
      .catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [classId]);

  const chapters = options?.subjects.find((x) => x.subject === subject)?.chapters || [];
  const parsed = source === "own" && text.trim() ? parseQuestionText(text) : null;
  const ready = classId && subject && due && (source === "bank" || (parsed && parsed.questions.length > 0 && parsed.errors.length === 0));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await callCollege("createHomework", { classId, subject, chapter, source, count, text, title, due });
      setDone(res);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Modal title="Homework set" onClose={onClose}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: GREEN, fontWeight: 600, marginBottom: 8 }}>
          <CheckCircle2 size={18} /> {done.count} questions sent to {classes.find((c) => c.id === classId)?.name}
        </div>
        <div style={{ fontSize: 13, color: TEXT, lineHeight: 1.6, marginBottom: 14 }}>
          Students see it in the iBuddie app under <b>My College → Homework</b>. Scores appear here as they submit.
        </div>
        <Button onClick={onClose}>Done</Button>
      </Modal>
    );
  }

  const tab = (key, label) => (
    <div key={key} onClick={() => setSource(key)} style={{ padding: "6px 14px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer", background: source === key ? INK : "transparent", color: source === key ? "#FFFFFF" : MUTED }}>{label}</div>
  );

  return (
    <Modal title="Set homework" onClose={onClose} width={620}>
      <ErrorNote>{error}</ErrorNote>
      <form onSubmit={submit}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0 12px" }}>
          <Field label="Class">
            <select value={classId} onChange={(e) => setClassId(e.target.value)} style={input}>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.exam})</option>)}
            </select>
          </Field>
          <Field label="Subject">
            <select value={subject} onChange={(e) => { setSubject(e.target.value); setChapter(""); }} style={input} disabled={!options}>
              {!options && <option>Loading…</option>}
              {options?.subjects.map((x) => <option key={x.subject}>{x.subject}</option>)}
            </select>
          </Field>
          <Field label="Due date" hint="Students can still submit late; it's marked late.">
            <input type="date" value={due} min={isoDay(Date.now())} max={isoDay(Date.now() + MAX_DUE_DAYS * DAY_MS)} onChange={(e) => setDue(e.target.value)} style={input} />
          </Field>
        </div>
        <div style={{ display: "flex", gap: 4, background: "#FFFFFF", border: `1px solid ${BORDER}`, borderRadius: 10, padding: 3, marginBottom: 14, width: "fit-content" }}>
          {tab("bank", "From the question bank")}
          {tab("own", "Type my own questions")}
        </div>
        {source === "bank" ? (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)", gap: "0 12px" }}>
            <Field label="Chapter" hint="Only questions our team has checked are used.">
              <select value={chapter} onChange={(e) => setChapter(e.target.value)} style={input} disabled={!options}>
                <option value="">All chapters (mixed)</option>
                {["1st", "2nd"].map((puc) => {
                  const list = chapters.filter((c) => c.puc === puc);
                  return list.length ? (
                    <optgroup key={puc} label={`${puc} PUC`}>
                      {list.map((c) => <option key={c.chapter} value={c.chapter}>{c.chapter}</option>)}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </Field>
            <Field label="Questions">
              <select value={count} onChange={(e) => setCount(Number(e.target.value))} style={input}>
                {HOMEWORK_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
          </div>
        ) : (
          <Field label={`Questions (up to ${MAX_HOMEWORK_QUESTIONS})`} hint="Each question: the question, four options A) to D), then Answer: and the letter. Explanation is optional.">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} style={{ ...input, fontFamily: "ui-monospace, monospace", fontSize: 12.5, resize: "vertical" }} placeholder={QUESTION_TEXT_EXAMPLE} />
            {parsed && (
              <div style={{ fontSize: 12.5, marginTop: 6 }}>
                <span style={{ color: GREEN, fontWeight: 600 }}>{parsed.questions.length} ready</span>
                {parsed.errors.length > 0 && <span style={{ color: GOLD, fontWeight: 600 }}> · {parsed.errors.length} need fixing</span>}
                {parsed.errors.slice(0, 4).map((x, i) => <div key={i} style={{ color: MUTED, marginTop: 3 }}>{x}</div>)}
              </div>
            )}
          </Field>
        )}
        <Field label="Title (optional)">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} style={input} placeholder={subject ? `${subject}${chapter ? ` – ${chapter}` : ""}` : "Weekend practice"} />
        </Field>
        <Button type="submit" disabled={busy || !ready}>{busy ? <Loader2 size={14} className="spin" /> : <ClipboardList size={14} />} Send to class</Button>
      </form>
    </Modal>
  );
}

function HomeworkResults({ id, onBack, act }) {
  const [res, setRes] = useState(null);
  const [error, setError] = useState("");
  const [showQs, setShowQs] = useState(false);

  useEffect(() => {
    let live = true;
    callCollege("homeworkDetail", { id }).then((r) => live && setRes(r)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);

  if (error) return <div style={panel}><Button small variant="secondary" onClick={onBack}><ArrowLeft size={13} /> Back</Button><div style={{ marginTop: 12 }}><ErrorNote>{error}</ErrorNote></div></div>;
  if (!res) return <div style={{ ...panel, color: MUTED, fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}><Loader2 size={15} className="spin" /> Loading results…</div>;

  const h = res.homework;
  const submitted = res.students.filter((s) => s.submittedAt);
  const missing = res.students.filter((s) => !s.submittedAt);
  const exportCsv = () => downloadCsv(`${slug(h.className)}-${slug(h.title)}.csv`, toCsv(
    ["Name", "Roll no", "Score", "Out of", "Percent", "Submitted", "Late"],
    res.students.map((s) => [s.name, s.rollNo, s.score ?? "", s.total ?? "", s.total ? Math.round((s.score / s.total) * 100) : "", s.submittedAt ? new Date(s.submittedAt).toLocaleString("en-IN") : "Not submitted", s.late ? "Yes" : ""]),
  ));
  const td = { fontSize: 13, color: TEXT, padding: "9px 10px", borderTop: `1px solid ${BORDER}`, whiteSpace: "nowrap" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Button small variant="secondary" onClick={onBack}><ArrowLeft size={13} /> All homework</Button>
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: 19, fontWeight: 800, color: TEXT }}>{h.title}</div>
          <div style={{ fontSize: 12.5, color: MUTED }}>{h.className} · {h.count} questions · set by {h.createdByName || "staff"} · <DueTag dueAt={h.dueAt} /></div>
        </div>
        <Button small variant="secondary" onClick={exportCsv}><Download size={13} /> Download scores</Button>
        <Button small variant="danger" onClick={async () => {
          if (window.confirm(`Delete "${h.title}"? Students' answers to it are deleted too.`) && (await act("deleteHomework", { id }))) onBack();
        }}><Trash2 size={13} /> Delete</Button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
        <StatTile label="Submitted" value={`${submitted.length} / ${res.students.length}`} />
        <StatTile label="Class average" value={h.avgPct === null ? "—" : `${h.avgPct}%`} />
        <StatTile label="Not submitted" value={missing.length} hint={Date.now() > h.dueAt ? "Past the due date" : "Still open"} />
      </div>
      <div style={panel}>
        <div style={sectionTitle}>Students</div>
        {res.students.length === 0 ? <div style={{ fontSize: 12.5, color: MUTED }}>No students in this class yet.</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
              <thead><tr>{["Student", "Roll no", "Score", "Submitted"].map((x) => <th key={x} style={{ textAlign: "left", fontSize: 11.5, color: MUTED, fontWeight: 600, padding: "8px 10px" }}>{x}</th>)}</tr></thead>
              <tbody>
                {[...submitted.sort((a, b) => b.score / b.total - a.score / a.total), ...missing].map((s) => (
                  <tr key={s.uid}>
                    <td style={{ ...td, fontWeight: 600 }}>{s.name}</td>
                    <td style={td}>{s.rollNo || "—"}</td>
                    <td style={td}>{s.submittedAt ? `${s.score}/${s.total} (${Math.round((s.score / s.total) * 100)}%)` : "—"}</td>
                    <td style={td}>{s.submittedAt ? <>{fmtDate(s.submittedAt)}{s.late && <span style={{ color: GOLD, fontWeight: 600 }}> · late</span>}</> : <span style={{ color: RED }}>Not submitted</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div style={panel}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 10 }}>
          <div style={{ ...sectionTitle, marginBottom: 0, flex: 1 }}>Questions and how the class did</div>
          <Button small variant="ghost" onClick={() => setShowQs((v) => !v)}>{showQs ? "Hide" : "Show"} questions</Button>
        </div>
        {res.questionStats.map((st, i) => {
          const q = h.questions[i];
          return (
            <div key={i} style={{ padding: "10px 0", borderTop: `1px solid ${BORDER}` }}>
              <div style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: TEXT, minWidth: 28 }}>Q{i + 1}</span>
                <span style={{ flex: 1, fontSize: 13, color: TEXT, overflow: showQs ? "visible" : "hidden", textOverflow: "ellipsis", whiteSpace: showQs ? "pre-wrap" : "nowrap" }}>{q.question}</span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: st.correctPct === null ? MUTED : st.correctPct < 40 ? RED : st.correctPct < 70 ? GOLD : GREEN, whiteSpace: "nowrap" }}>
                  {st.correctPct === null ? "—" : `${st.correctPct}% right`}
                </span>
              </div>
              {showQs && (
                <div style={{ margin: "6px 0 0 38px", fontSize: 12.5, color: TEXT, lineHeight: 1.6 }}>
                  {q.options.map((o, j) => (
                    <div key={j} style={{ color: j === q.correctIndex ? GREEN : TEXT, fontWeight: j === q.correctIndex ? 700 : 400 }}>{LETTERS[j]}) {o}{j === q.correctIndex ? " ✓" : ""}</div>
                  ))}
                  {q.explanation && <div style={{ color: MUTED, marginTop: 4 }}>{q.explanation}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function HomeworkPage({ data, classNameById, act, onSetHomework, PageHeader, initialClassId = "" }) {
  const [classFilter, setClassFilter] = useState(initialClassId);
  const [openId, setOpenId] = useState(null);
  const list = (data.homework || []).filter((h) => !classFilter || h.classId === classFilter);

  if (openId) return <HomeworkResults id={openId} onBack={() => setOpenId(null)} act={act} />;

  return (
    <>
      <PageHeader
        title="Homework"
        subtitle="Short tests for a class. Students answer in the iBuddie app; scores come back here."
        actions={<Button disabled={data.classes.length === 0} onClick={() => onSetHomework(classFilter || null)}><Plus size={15} /> Set homework</Button>}
      />
      <div style={panel}>
        <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap", alignItems: "center" }}>
          <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} style={{ ...input, width: "auto", minWidth: 180 }}>
            <option value="">All classes</option>
            {data.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <span style={{ fontSize: 12.5, color: MUTED }}>{list.length} homework</span>
        </div>
        {data.classes.length === 0 ? (
          <div style={{ fontSize: 13, color: MUTED }}>Create a class first, then set homework for it.</div>
        ) : list.length === 0 ? (
          <div style={{ fontSize: 13, color: MUTED }}>No homework yet. Tap <b>Set homework</b> to send your first one.</div>
        ) : list.map((h) => {
          const pct = h.classSize ? Math.round((h.submitted / h.classSize) * 100) : 0;
          return (
            <div key={h.id} onClick={() => setOpenId(h.id)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 4px", borderTop: `1px solid ${BORDER}`, cursor: "pointer", flexWrap: "wrap" }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: PAPER, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><ClipboardList size={18} color={INK} /></div>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.title}</div>
                <div style={{ fontSize: 12, color: MUTED }}>{classNameById[h.classId] || "Removed class"} · {h.count} questions · by {h.createdByName || "staff"}</div>
              </div>
              <div style={{ flex: "0 1 170px", minWidth: 140 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: MUTED, marginBottom: 4 }}>
                  <span>{h.submitted}/{h.classSize ?? "?"} submitted</span>
                  <span>{h.avgPct === null ? "" : `avg ${h.avgPct}%`}</span>
                </div>
                <div style={{ height: 6, borderRadius: 4, background: PAPER, overflow: "hidden" }}><div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: INK }} /></div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 4, minWidth: 110, justifyContent: "flex-end" }}><Clock3 size={12} color={MUTED} /><DueTag dueAt={h.dueAt} /></div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// Compact list for a class page.
export function ClassHomework({ homework, onOpenAll, onSet }) {
  return (
    <div style={panel}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <div style={{ ...sectionTitle, marginBottom: 0, flex: 1 }}>Homework ({homework.length})</div>
        <Button small onClick={onSet}><Plus size={13} /> Set homework</Button>
        {homework.length > 0 && <Button small variant="secondary" onClick={onOpenAll}>See results</Button>}
      </div>
      {homework.length === 0 ? <div style={{ fontSize: 12.5, color: MUTED }}>Nothing set yet.</div> : homework.slice(0, 5).map((h) => (
        <div key={h.id} style={{ ...card, padding: "8px 0", border: "none", borderTop: `1px solid ${BORDER}`, borderRadius: 0, display: "flex", gap: 10, fontSize: 13 }}>
          <span style={{ flex: 1, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.title}</span>
          <span style={{ color: MUTED, whiteSpace: "nowrap" }}>{h.submitted}/{h.classSize ?? "?"} · {h.avgPct === null ? "—" : `${h.avgPct}%`}</span>
          <DueTag dueAt={h.dueAt} />
        </div>
      ))}
    </div>
  );
}
