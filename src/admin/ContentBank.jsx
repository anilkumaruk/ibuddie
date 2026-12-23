import { useState, useEffect, useCallback } from "react";
import { Loader2, Check, Pencil, Ban, Flag, Plus } from "lucide-react";
import { TEXT, MUTED, BORDER, GREEN, RED, panel, input } from "../college/theme.js";
import { Button, ErrorNote, Modal, Field } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Tabs, Pill, Empty, Alert, num } from "./kit.jsx";
import AddQuestions from "./AddQuestions.jsx";
import { STORED_PYQ_PAPERS } from "../data/pyqPapers.js";
import { answerText } from "../../lib/pyqQuestions.js";
import { paperLabel } from "../data/pyqChapters.js";

// Content bank (AI_COST_PLAN_SPEC.md §6.4): the pre-generated questions, PYQ solutions and
// important topics. Items the two models disagreed on ("Needs review") open first; students
// never see them until they're verified here. Anything can be spot-checked and edited.

const COLLECTIONS = [
  { key: "questionBank", label: "Questions" },
  { key: "pyqSolutions", label: "PYQ solutions" },
  { key: "importantTopics", label: "Important topics" },
];
const STATUS_TABS = [
  { key: "needsReview", label: "Needs review", tone: "red" },
  { key: "unchecked", label: "Not checked yet", tone: "gold" },
  { key: "verified", label: "Verified", tone: "green" },
  { key: "rejected", label: "Rejected", tone: "grey" },
];
const EXAM_LIST = ["NEET", "JEE", "KCET", "Boards"];
const SUBJECT_LIST = ["Physics", "Chemistry", "Mathematics", "Biology"];
const L = ["A", "B", "C", "D"];

function Options({ options, correct, checker, paperKey }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, margin: "8px 0" }}>
      {options.map((o, i) => {
        const tags = [];
        if (i === correct) tags.push(<Pill key="a" tone="green">answer</Pill>);
        if (paperKey != null && i === paperKey) tags.push(<Pill key="k" tone="ink">paper key</Pill>);
        if (checker != null && i === checker) tags.push(<Pill key="c" tone={checker === correct ? "green" : "red"}>second check</Pill>);
        return (
          <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: TEXT, padding: "4px 8px", borderRadius: 8, background: i === correct ? "#EEF6F0" : "transparent" }}>
            <b style={{ width: 16 }}>{L[i]}</b><span style={{ flex: 1 }}>{o}</span><span style={{ display: "flex", gap: 4 }}>{tags}</span>
          </div>
        );
      })}
    </div>
  );
}

// The real past-paper question a twin was modelled on, to compare while reviewing.
function BasedOn({ ref_ }) {
  const bundled = STORED_PYQ_PAPERS[ref_.paper]?.[ref_.index];
  const [fetched, setFetched] = useState(null);
  const real = bundled || fetched;
  // Papers transcribed into the bank are loaded when the reviewer opens this.
  const load = () => {
    if (bundled || fetched) return;
    fetch(`/api/public?what=pyqPaper&paper=${encodeURIComponent(ref_.paper)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setFetched(d?.questions?.[ref_.index] || false))
      .catch(() => setFetched(false));
  };
  return (
    <details onToggle={load} style={{ fontSize: 12.5, color: MUTED, marginBottom: 8 }}>
      <summary style={{ cursor: "pointer" }}>Based on {paperLabel(ref_.paper, ref_.index)}</summary>
      {real ? <div style={{ whiteSpace: "pre-wrap", marginTop: 6 }}>{real.question}{"\n"}{(real.options || []).map((o, i) => `${"ABCD"[i]}. ${o}`).join("\n")}{answerText(real) && `\nAnswer: ${answerText(real)}`}</div> : <div style={{ marginTop: 6 }}>{fetched === null ? "Loading…" : "That paper isn't stored any more."}</div>}
    </details>
  );
}

function ItemBody({ collection, item }) {
  if (collection === "questionBank") {
    return (
      <>
        {item.basedOn && <BasedOn ref_={item.basedOn} />}
        <div style={{ fontSize: 14, color: TEXT, whiteSpace: "pre-wrap" }}>{item.question}</div>
        <Options options={item.options || []} correct={item.correctIndex} checker={item.check?.answer} />
        {item.explanation && <div style={{ fontSize: 12.5, color: MUTED, whiteSpace: "pre-wrap" }}>{item.explanation}</div>}
      </>
    );
  }
  if (collection === "pyqSolutions") {
    return (
      <>
        <div style={{ fontSize: 14, color: TEXT, whiteSpace: "pre-wrap" }}>{item.question}</div>
        <Options options={item.options || []} correct={item.answerIndex} paperKey={item.correctIndex} checker={item.check?.answer} />
        <div style={{ fontSize: 12.5, color: MUTED, whiteSpace: "pre-wrap" }}>{item.solution}</div>
      </>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {(item.topics || []).map((t, i) => (
        <div key={i} style={{ fontSize: 13, color: TEXT }}>
          <b>{t.topic}</b> — {t.why}
          <div style={{ color: MUTED, fontSize: 12.5 }}>Focus: {t.focus}</div>
          <ol style={{ margin: "4px 0 0 18px", padding: 0, color: MUTED, fontSize: 12.5 }}>{(t.sampleQuestions || []).map((q, j) => <li key={j}>{q}</li>)}</ol>
        </div>
      ))}
    </div>
  );
}

function heading(collection, item) {
  if (collection === "pyqSolutions") return `${item.paper} · Q${(item.index ?? 0) + 1}`;
  const bits = [item.exam, item.subject, item.puc && `${item.puc} PUC`, item.chapter || "No chapter", item.difficulty].filter(Boolean);
  if (collection === "importantTopics" && item.weightage) bits.push(`weightage ${item.weightage}`);
  return bits.join(" · ");
}

function Editor({ collection, item, onClose, onSaved }) {
  const [draft, setDraft] = useState(() => {
    if (collection === "questionBank") return { question: item.question, options: [...(item.options || ["", "", "", ""])], correctIndex: item.correctIndex, explanation: item.explanation || "", topic: item.topic || "", difficulty: item.difficulty || "Medium" };
    if (collection === "pyqSolutions") return { solution: item.solution || "" };
    return { json: JSON.stringify({ weightage: item.weightage, topics: item.topics }, null, 2) };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k, v) => setDraft((d) => ({ ...d, [k]: v }));

  async function save(status) {
    setBusy(true);
    setError("");
    try {
      let edited = draft;
      if (collection === "importantTopics") {
        try {
          edited = JSON.parse(draft.json);
        } catch {
          throw new Error("That isn't valid JSON.");
        }
      }
      await callAdmin("bank-save", { collection, id: item.id, shard: item.shard, item: edited, status });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Edit · ${heading(collection, item)}`} onClose={onClose} width={720}>
      <ErrorNote>{error}</ErrorNote>
      {collection === "questionBank" && (
        <>
          <Field label="Question"><textarea rows={4} value={draft.question} onChange={(e) => set("question", e.target.value)} style={{ ...input, resize: "vertical" }} /></Field>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <input type="radio" name="correct" checked={draft.correctIndex === i} onChange={() => set("correctIndex", i)} title="Correct answer" />
              <input value={draft.options[i] || ""} onChange={(e) => set("options", draft.options.map((o, j) => (j === i ? e.target.value : o)))} placeholder={`Option ${L[i]}`} style={input} />
            </div>
          ))}
          <Field label="Explanation"><textarea rows={4} value={draft.explanation} onChange={(e) => set("explanation", e.target.value)} style={{ ...input, resize: "vertical" }} /></Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Field label="Topic"><input value={draft.topic} onChange={(e) => set("topic", e.target.value)} style={input} /></Field>
            <Field label="Difficulty"><select value={draft.difficulty} onChange={(e) => set("difficulty", e.target.value)} style={input}>{["Easy", "Medium", "Hard"].map((d) => <option key={d}>{d}</option>)}</select></Field>
          </div>
        </>
      )}
      {collection === "pyqSolutions" && (
        <Field label="Solution" hint="The paper's own answer key stays as it is.">
          <textarea rows={10} value={draft.solution} onChange={(e) => set("solution", e.target.value)} style={{ ...input, resize: "vertical" }} />
        </Field>
      )}
      {collection === "importantTopics" && (
        <Field label="Chapter (JSON)" hint='{ "weightage": "High", "topics": [{ "topic", "why", "focus", "sampleQuestions": ["…", "…"] }] }'>
          <textarea rows={18} value={draft.json} onChange={(e) => set("json", e.target.value)} style={{ ...input, resize: "vertical", fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
        </Field>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 6 }}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="secondary" onClick={() => save(item.status)} disabled={busy}>Save, keep status</Button>
        <Button onClick={() => save("verified")} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} Save and verify</Button>
      </div>
    </Modal>
  );
}

export default function ContentBank() {
  const [collection, setCollection] = useState("questionBank");
  const [status, setStatus] = useState("needsReview");
  const [exam, setExam] = useState("");
  const [subject, setSubject] = useState("");
  const [items, setItems] = useState(null);
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);
  const [acting, setActing] = useState("");
  const [adding, setAdding] = useState(false);
  const summary = useAdminData("bank-summary");
  const counts = summary.data?.counts || {};

  const load = useCallback(async (after = null) => {
    setBusy(true);
    setError("");
    try {
      const r = await callAdmin("bank-list", { collection, status, exam, subject, after });
      setItems((prev) => (after ? [...(prev || []), ...r.items] : r.items));
      setNext(r.next);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [collection, status, exam, subject]);

  useEffect(() => { load(); }, [load]);

  async function move(item, to) {
    setActing(item.id);
    setError("");
    try {
      await callAdmin("bank-save", { collection, id: item.id, shard: item.shard, status: to });
      setItems((list) => list.filter((x) => x.id !== item.id));
      summary.reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setActing("");
    }
  }

  const total = (c) => Object.values(counts[c] || {}).reduce((a, n) => a + (n || 0), 0);

  return (
    <div>
      <PageHeader title="Content bank" subtitle="Pre-written questions, PYQ solutions and important topics. Students only see verified items." busy={busy || summary.busy} onRefresh={() => { summary.reload(); load(); }}>
        <Button onClick={() => setAdding(true)}><Plus size={14} /> Add questions</Button>
      </PageHeader>
      {summary.data && !bankHasItems(counts) && (
        <Alert tone="gold">The bank is empty. Add chapter-wise questions with <b>Add questions</b>, or fill it with <code>node scripts/build-content-bank.js plan</code> (see the script's header). Until then the app keeps writing tests live.</Alert>
      )}
      <Tabs tabs={COLLECTIONS.map((c) => ({ key: c.key, label: c.label, count: counts[c.key]?.needsReview || 0 }))} value={collection} onChange={(c) => { setCollection(c); setItems(null); }} />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
        {STATUS_TABS.map((s) => (
          <Button key={s.key} small variant={status === s.key ? "primary" : "secondary"} onClick={() => { setStatus(s.key); setItems(null); }}>
            {s.label} <span style={{ opacity: 0.7 }}>{num(counts[collection]?.[s.key])}</span>
          </Button>
        ))}
        {collection !== "pyqSolutions" && (
          <>
            <select value={exam} onChange={(e) => setExam(e.target.value)} style={{ ...input, width: "auto" }}><option value="">All exams</option>{EXAM_LIST.map((x) => <option key={x}>{x}</option>)}</select>
            <select value={subject} onChange={(e) => setSubject(e.target.value)} style={{ ...input, width: "auto" }}><option value="">All subjects</option>{SUBJECT_LIST.map((x) => <option key={x}>{x}</option>)}</select>
          </>
        )}
        <span style={{ fontSize: 12.5, color: MUTED, marginLeft: "auto" }}>{num(total(collection))} in all</span>
      </div>
      <ErrorNote>{error || summary.error}</ErrorNote>

      {items == null ? (
        <div style={{ padding: 40, textAlign: "center" }}><Loader2 size={22} color={MUTED} className="spin" /></div>
      ) : items.length === 0 ? (
        <Empty>Nothing here.</Empty>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {items.map((item) => (
            <div key={item.id} style={{ ...panel, padding: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
                <div style={{ fontSize: 12, color: MUTED }}>{heading(collection, item)}</div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  {item.source === "live" && <Pill tone="gold">from a live mock</Pill>}
                  {item.source === "twin" && <Pill tone="ink">AI twin of a past-paper question</Pill>}
                  {item.source === "admin" && <Pill tone="green">added by {item.createdBy || "the team"}</Pill>}
                  {item.reviewedBy && <Pill>reviewed by {item.reviewedBy}</Pill>}
                  <code style={{ fontSize: 11 }}>{item.id}</code>
                </div>
              </div>
              <ItemBody collection={collection} item={item} />
              <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap", borderTop: `1px solid ${BORDER}`, paddingTop: 10 }}>
                {status !== "verified" && <Button small onClick={() => move(item, "verified")} disabled={acting === item.id}><Check size={13} color={GREEN} /> Verify</Button>}
                <Button small variant="secondary" onClick={() => setEditing(item)} disabled={acting === item.id}><Pencil size={13} /> Edit</Button>
                {status !== "needsReview" && <Button small variant="secondary" onClick={() => move(item, "needsReview")} disabled={acting === item.id}><Flag size={13} /> Needs review</Button>}
                {status !== "rejected" && <Button small variant="secondary" onClick={() => move(item, "rejected")} disabled={acting === item.id}><Ban size={13} color={RED} /> Reject</Button>}
              </div>
            </div>
          ))}
          {next && <Button variant="secondary" onClick={() => load(next)} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : null} Load more</Button>}
        </div>
      )}

      {adding && <AddQuestions onClose={() => setAdding(false)} onAdded={() => { summary.reload(); if (collection === "questionBank" && status === "verified") load(); }} />}

      {editing && (
        <Editor
          collection={collection}
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); summary.reload(); load(); }}
        />
      )}
    </div>
  );
}

function bankHasItems(counts) {
  return COLLECTIONS.some((c) => Object.values(counts[c.key] || {}).some((n) => n > 0));
}
