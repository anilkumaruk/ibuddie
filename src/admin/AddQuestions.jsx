import { useState, useEffect, useMemo } from "react";
import { Loader2, Check, Plus } from "lucide-react";
import { TEXT, MUTED, BORDER, GREEN, RED, panel, input } from "../college/theme.js";
import { Button, ErrorNote, Modal, Field } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { Tabs } from "./kit.jsx";
import { PUC_SYLLABUS } from "../data/pucSyllabus.js";
import { EXAM_SUBJECTS, parseQuestionText, QUESTION_TEXT_EXAMPLE } from "../../lib/bank.js";

// Content bank → "Add questions": the team writes chapter-wise questions for Chapter Tests and
// mock tests. They're saved as verified, so students get them straight away (and before any
// live-written question). One at a time in a form, or many at once pasted as text.

const L = ["A", "B", "C", "D"];
const EXAMS = Object.keys(EXAM_SUBJECTS);
const SUBJECTS = ["Physics", "Chemistry", "Mathematics", "Biology"];
const blank = () => ({ question: "", options: ["", "", "", ""], correctIndex: null, explanation: "", topic: "", difficulty: "Medium" });
const textarea = { ...input, resize: "vertical", fontFamily: "inherit" };

export default function AddQuestions({ onClose, onAdded }) {
  const [subject, setSubject] = useState("Physics");
  const [exams, setExams] = useState(["NEET", "KCET"]);
  const [puc, setPuc] = useState("2nd");
  const [chapter, setChapter] = useState("");
  const [counts, setCounts] = useState({}); // { exam: { "1st": { chapter: n } } }
  const [mode, setMode] = useState("one");
  const [draft, setDraft] = useState(blank);
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const validExams = EXAMS.filter((ex) => EXAM_SUBJECTS[ex].includes(subject));
  const chosenExams = exams.filter((ex) => validExams.includes(ex));
  const chapters = PUC_SYLLABUS[subject]?.[puc] || [];
  const parsed = useMemo(() => (mode === "paste" && paste.trim() ? parseQuestionText(paste) : null), [mode, paste]);

  // How many verified questions each chapter already has, per exam.
  useEffect(() => {
    let live = true;
    Promise.all(validExams.map((ex) => callAdmin("bank-chapter-counts", { exam: ex, subject }).then((r) => [ex, r.chapters]).catch(() => [ex, null])))
      .then((rows) => live && setCounts(Object.fromEntries(rows)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, done]);

  const have = (ch) => chosenExams.map((ex) => `${ex} ${counts[ex]?.[puc]?.[ch] ?? 0}`).join(" · ");
  const setD = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const toggleExam = (ex) => setExams((list) => (list.includes(ex) ? list.filter((x) => x !== ex) : [...list, ex]));

  async function save() {
    setError("");
    setDone("");
    if (!chosenExams.length) return setError("Pick at least one exam.");
    if (!chapter) return setError("Pick a chapter.");
    let questions;
    if (mode === "one") {
      if (!draft.question.trim() || draft.options.some((o) => !o.trim())) return setError("Fill in the question and all four options.");
      if (draft.correctIndex == null) return setError("Tick the correct answer.");
      questions = [draft];
    } else {
      if (!parsed?.questions.length) return setError(parsed?.errors[0] || "Paste at least one question.");
      if (parsed.errors.length) return setError(`Fix these first: ${parsed.errors.join(" ")}`);
      questions = parsed.questions;
    }
    setBusy(true);
    try {
      const r = await callAdmin("bank-add", { exams: chosenExams, subject, puc, chapter, questions });
      setDone(`Added ${questions.length} question${questions.length === 1 ? "" : "s"} to ${chapter} for ${chosenExams.join(", ")} (${r.added} in all). Students get them now.`);
      if (mode === "one") setDraft(blank());
      else setPaste("");
      onAdded?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Add questions" onClose={onClose} width={820}>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 12 }}>
        Questions added here are saved as verified: students get them in Chapter Tests and mock tests right away, before any AI-written ones. Write them at the real exam's level.
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="Subject">
          <select value={subject} onChange={(e) => { setSubject(e.target.value); setChapter(""); }} style={input}>{SUBJECTS.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <Field label="Year">
          <select value={puc} onChange={(e) => { setPuc(e.target.value); setChapter(""); }} style={input}><option value="1st">1st PUC</option><option value="2nd">2nd PUC</option></select>
        </Field>
      </div>
      <Field label="For which exams" hint="A copy is saved for each exam ticked; tick only exams whose level the questions match.">
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", paddingTop: 2 }}>
          {EXAMS.map((ex) => (
            <label key={ex} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, color: validExams.includes(ex) ? TEXT : MUTED }}>
              <input type="checkbox" disabled={!validExams.includes(ex)} checked={chosenExams.includes(ex)} onChange={() => toggleExam(ex)} /> {ex}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Chapter" hint="Numbers are the verified questions each chapter already has, per exam ticked.">
        <select value={chapter} onChange={(e) => setChapter(e.target.value)} style={input}>
          <option value="">Pick a chapter…</option>
          {chapters.map((ch) => <option key={ch} value={ch}>{ch}{chosenExams.length ? `  (${have(ch)})` : ""}</option>)}
        </select>
      </Field>

      <Tabs tabs={[{ key: "one", label: "One at a time" }, { key: "paste", label: "Paste many" }]} value={mode} onChange={(m) => { setMode(m); setError(""); }} />

      {mode === "one" ? (
        <>
          <Field label="Question" hint="Line breaks are kept: put each statement, List-I/List-II item or Assertion/Reason on its own line.">
            <textarea rows={5} value={draft.question} onChange={(e) => setD("question", e.target.value)} style={textarea} />
          </Field>
          <div style={{ fontSize: 12, fontWeight: 600, color: TEXT, marginBottom: 5 }}>Options (tick the correct one)</div>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <input type="radio" name="add-correct" checked={draft.correctIndex === i} onChange={() => setD("correctIndex", i)} title="Correct answer" />
              <b style={{ width: 14, fontSize: 13 }}>{L[i]}</b>
              <input value={draft.options[i]} onChange={(e) => setD("options", draft.options.map((o, j) => (j === i ? e.target.value : o)))} style={input} />
            </div>
          ))}
          <Field label="Explanation (shown after the test)"><textarea rows={3} value={draft.explanation} onChange={(e) => setD("explanation", e.target.value)} style={textarea} /></Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label="Sub-topic (optional)"><input value={draft.topic} onChange={(e) => setD("topic", e.target.value)} placeholder="e.g. Projectile motion" style={input} /></Field>
            <Field label="Difficulty"><select value={draft.difficulty} onChange={(e) => setD("difficulty", e.target.value)} style={input}>{["Easy", "Medium", "Hard"].map((d) => <option key={d}>{d}</option>)}</select></Field>
          </div>
        </>
      ) : (
        <>
          <Field label="Questions" hint='Start each with "Q1." (or "1."), options A) to D) on their own lines, then "Answer: B". Explanation, Topic and Difficulty lines are optional. Up to 50 at a time.'>
            <textarea rows={14} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={QUESTION_TEXT_EXAMPLE} style={{ ...textarea, fontFamily: "ui-monospace, monospace", fontSize: 12.5 }} />
          </Field>
          {parsed && (
            <div style={{ ...panel, padding: 12, marginBottom: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: parsed.errors.length ? RED : GREEN, marginBottom: 6 }}>
                {parsed.questions.length} ready{parsed.errors.length ? ` · ${parsed.errors.length} to fix` : ""}
              </div>
              {parsed.errors.map((e) => <div key={e} style={{ fontSize: 12.5, color: RED }}>{e}</div>)}
              <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto", marginTop: 6 }}>
                {parsed.questions.map((q, i) => (
                  <div key={i} style={{ borderTop: i ? `1px solid ${BORDER}` : "none", paddingTop: i ? 8 : 0, fontSize: 12.5, color: TEXT }}>
                    <div style={{ whiteSpace: "pre-wrap" }}><b>{i + 1}.</b> {q.question}</div>
                    {q.options.map((o, j) => <div key={j} style={{ color: j === q.correctIndex ? GREEN : MUTED, fontWeight: j === q.correctIndex ? 600 : 400 }}>{L[j]}) {o}</div>)}
                    <div style={{ color: MUTED }}>{q.difficulty}{q.topic ? ` · ${q.topic}` : ""}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <ErrorNote>{error}</ErrorNote>
      {done && <div style={{ fontSize: 13, color: GREEN, marginBottom: 10, display: "flex", gap: 6, alignItems: "center" }}><Check size={14} /> {done}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>Close</Button>
        <Button onClick={save} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} {mode === "one" ? "Add question" : `Add ${parsed?.questions.length || ""} questions`}
        </Button>
      </div>
    </Modal>
  );
}
