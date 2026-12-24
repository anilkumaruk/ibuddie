import { useState, useEffect } from "react";
import { ClipboardList, ArrowLeft, Loader2, CheckCircle2, Clock3, RefreshCw } from "lucide-react";
import { callCollege } from "../collegeApi.js";
import { T } from "../theme.js";
import { Button, Card, Tag, Option, EmptyState, ProgressBar } from "../ui/kit.jsx";

// My College → Homework (students). The list comes with the college dashboard; one homework's
// questions are fetched when opened. Answers are checked on the server and shown after submit.

const LETTERS = "ABCDEF";
const dateLabel = (ts) => new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function StateChip({ h }) {
  const map = {
    done: { text: `${h.score}/${h.total}`, bg: T.greenSoft, fg: T.green },
    late: { text: `${h.score}/${h.total} · late`, bg: T.goldSoft, fg: T.goldDark },
    overdue: { text: "Missed · still open", bg: T.redSoft, fg: T.red },
    pending: { text: `Due ${dateLabel(h.dueAt)}`, bg: T.sunk, fg: T.ink2 },
  }[h.state] || { text: "", bg: T.sunk, fg: T.ink2 };
  return <span style={{ fontSize: 11.5, fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: map.bg, color: map.fg, whiteSpace: "nowrap" }}>{map.text}</span>;
}

export function HomeworkList({ homework, onOpen }) {
  const todo = homework.filter((h) => h.state === "pending" || h.state === "overdue");
  return (
    <>
      {homework.length === 0 ? (
        <EmptyState icon={ClipboardList} text="No homework yet. When your teacher sets some, it shows up here." />
      ) : homework.slice(0, 10).map((h) => (
        <button key={h.id} onClick={() => onOpen(h.id)} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", background: T.card, border: `1px solid ${todo.includes(h) ? T.ink : T.rule}`, borderRadius: 14, padding: "12px 14px", cursor: "pointer", fontFamily: "inherit" }}>
          <ClipboardList size={20} color={T.ink2} style={{ flex: "none" }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 14.5, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{h.title}</span>
            <span style={{ display: "block", fontSize: 12, color: T.ink3, marginTop: 2 }}>{h.count} questions{h.createdByName ? ` · ${h.createdByName}` : ""}</span>
          </span>
          <StateChip h={h} />
        </button>
      ))}
    </>
  );
}

export function HomeworkSheet({ id, onClose, onSubmitted }) {
  const [hw, setHw] = useState(null);
  const [submission, setSubmission] = useState(null);
  const [answers, setAnswers] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    callCollege("homeworkGet", { id })
      .then((r) => {
        if (!live) return;
        setHw(r.homework);
        setSubmission(r.submission);
        setAnswers(r.submission?.answers || r.homework.questions.map(() => null));
      })
      .catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);

  async function submit() {
    const blank = answers.filter((a) => a === null).length;
    if (blank && !window.confirm(`${blank} question${blank > 1 ? "s are" : " is"} not answered. Submit anyway? You can only submit once.`)) return;
    setBusy(true);
    setError("");
    try {
      const r = await callCollege("submitHomework", { id, answers });
      setHw((h) => ({ ...h, questions: r.questions }));
      setSubmission(r.submission);
      setAnswers(r.submission.answers);
      onSubmitted?.();
      window.scrollTo?.(0, 0);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <button onClick={onClose} style={{ display: "inline-flex", alignItems: "center", gap: 6, border: "none", background: "transparent", color: T.ink2, fontSize: 13.5, fontWeight: 600, cursor: "pointer", padding: "6px 0", fontFamily: "inherit" }}>
      <ArrowLeft size={15} /> My College
    </button>
  );

  if (error && !hw) return <div style={{ maxWidth: 640, margin: "0 auto", width: "100%" }}>{back}<EmptyState text={error} action={<><RefreshCw size={14} /> Back</>} onAction={onClose} /></div>;
  if (!hw) return <div style={{ margin: "auto", color: T.ink3, fontSize: 13.5, display: "flex", alignItems: "center", gap: 8 }}><Loader2 size={16} className="spin" /> Loading homework…</div>;

  const done = Boolean(submission);
  const answered = answers.filter((a) => a !== null).length;
  const overdue = Date.now() > hw.dueAt;

  return (
    <div style={{ maxWidth: 640, margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
      {back}
      <Card style={{ padding: 16 }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {hw.subject && <Tag subject={hw.subject} />}
          {hw.chapter && <Tag>{hw.chapter}</Tag>}
        </div>
        <div style={{ fontSize: 17, fontWeight: 700, color: T.ink }}>{hw.title}</div>
        <div style={{ fontSize: 12.5, color: T.ink3, marginTop: 3, display: "flex", alignItems: "center", gap: 5 }}>
          <Clock3 size={12} /> {overdue ? `Was due ${dateLabel(hw.dueAt)} — you can still submit` : `Due ${dateLabel(hw.dueAt)}`}{hw.createdByName ? ` · from ${hw.createdByName}` : ""}
        </div>
        {done ? (
          <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 10, color: T.green, fontWeight: 700, fontSize: 15 }}>
            <CheckCircle2 size={20} /> You scored {submission.score} / {submission.total}{submission.late ? <span style={{ color: T.goldDark, fontSize: 12.5 }}>· submitted late</span> : null}
          </div>
        ) : (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: T.ink3, marginBottom: 5 }}>{answered} of {hw.questions.length} answered</div>
            <ProgressBar value={answered / hw.questions.length} />
          </div>
        )}
      </Card>

      {hw.questions.map((q, i) => (
        <Card key={i} style={{ padding: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: T.ink3, marginBottom: 4 }}>Question {i + 1}</div>
          <div style={{ fontSize: 14.5, lineHeight: "22px", color: T.ink, marginBottom: 10, whiteSpace: "pre-wrap" }}>{q.question}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {q.options.map((o, j) => {
              let state;
              if (done) state = j === q.correctIndex ? "correct" : answers[i] === j ? "wrong" : undefined;
              else if (answers[i] === j) state = "selected";
              return (
                <Option key={j} letter={LETTERS[j]} state={state} disabled={done} onClick={() => setAnswers((a) => a.map((x, k) => (k === i ? (x === j ? null : j) : x)))}>
                  {o}
                </Option>
              );
            })}
          </div>
          {done && answers[i] === null && <div style={{ fontSize: 12.5, color: T.goldDark, marginTop: 8 }}>Not answered</div>}
          {done && q.explanation && <div style={{ fontSize: 13, color: T.ink2, marginTop: 10, lineHeight: "19px", whiteSpace: "pre-wrap" }}>{q.explanation}</div>}
        </Card>
      ))}

      {error && <div style={{ fontSize: 13, color: T.red }}>{error}</div>}
      {done ? (
        <Button variant="secondary" onClick={onClose}>Back to My College</Button>
      ) : (
        <Button onClick={submit} disabled={busy || answered === 0}>
          {busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />} Submit answers
        </Button>
      )}
      <div style={{ height: 8 }} />
    </div>
  );
}
