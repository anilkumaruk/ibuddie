import { Flame, Calendar, ArrowRight, Presentation, Sigma, BookMarked, Zap, ListChecks, Brain } from "lucide-react";
import { T, SUBJECT } from "../theme.js";
import { ProgressBar } from "../ui/kit.jsx";
import { FORMULA_BANK } from "../data/formulaBank.js";

// Right-hand context panel for an open doubt on wide laptops (REDESIGN_SPEC.md §7, page 12):
// today's streak and doubts left, a daily-mock card, and "Related in syllabus" links worked
// out from the doubt's subject and topic. Everything here is real app data or a link — no
// made-up counts.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const STOP = new Set(["with", "from", "that", "this", "what", "which", "into", "their", "about", "using", "between", "under", "over", "and", "the"]);

// The Formula Bank chapter that best matches a topic, by shared words in the chapter name and
// its formula names. null when nothing matches.
function matchFormulaChapter(subjectLabel, topic) {
  const bank = FORMULA_BANK[subjectLabel];
  if (!bank || !topic) return null;
  const words = topic.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));
  if (!words.length) return null;
  let best = null;
  for (const [year, chapters] of Object.entries(bank)) {
    for (const [chapter, list] of Object.entries(chapters)) {
      const hay = `${chapter} ${list.map((f) => f.name).join(" ")}`.toLowerCase();
      const score = words.filter((w) => hay.includes(w.slice(0, Math.max(4, w.length - 2)))).length;
      if (score > 0 && (!best || score > best.score)) best = { year, chapter, count: list.length, score };
    }
  }
  return best;
}

function Row({ icon: Icon, title, sub, onClick, tone }) {
  return (
    <button
      onClick={onClick}
      style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 52, padding: "8px 0", border: "none", borderBottom: `1px solid ${T.rule}`, background: "transparent", cursor: "pointer", textAlign: "left", fontFamily: "inherit" }}
    >
      <span style={{ width: 30, height: 30, borderRadius: 9, background: tone?.bg || T.sunk, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <Icon size={15} color={tone?.fg || T.ink2} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
        {sub && <span style={{ display: "block", fontSize: 11.5, color: T.ink3, marginTop: 1 }}>{sub}</span>}
      </span>
      <ArrowRight size={14} color={T.ink3} style={{ flexShrink: 0 }} />
    </button>
  );
}

export default function ContextPanel({ streak, usage, subjectLabel, topic, revisionDue, onGo, onFormula, onPractice, canPractice }) {
  const isSubject = subjectLabel && subjectLabel !== "General";
  const tone = SUBJECT[subjectLabel] || SUBJECT.General;
  const formula = isSubject ? matchFormulaChapter(subjectLabel, topic) : null;
  const usedUp = usage && usage.limit !== Infinity && usage.remaining <= 0;

  return (
    <aside aria-label="Today and related" style={{ width: 280, flexShrink: 0, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, paddingTop: 4 }}>
      <div style={label}>Today</div>
      <div style={{ background: T.card, border: `1px solid ${T.rule}`, borderRadius: T.radius.lg, padding: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 36, height: 36, borderRadius: 10, background: T.goldSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Flame size={18} color={streak > 0 ? "#D9720D" : T.goldDark} fill={streak > 0 ? "#D9720D" : "none"} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>{streak > 0 ? `${streak}-day streak` : "No streak yet"}</div>
            <div style={{ fontSize: 12, color: T.ink3 }}>{streak > 0 ? "Study something every day to keep it" : "Ask a doubt or take a test to start one"}</div>
          </div>
        </div>
        {usage && usage.limit !== Infinity && usage.limit > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: T.ink3, marginBottom: 5 }}>
              <span>{`${usage.modelLabel} doubts left ${usage.periodWord || ""}`.trim()}</span>
              <span style={{ color: usedUp ? T.red : T.ink2, fontWeight: 600 }}>{usage.remaining}/{usage.limit}</span>
            </div>
            <ProgressBar value={usage.remaining / usage.limit} color={usedUp ? T.red : T.gold} />
          </div>
        )}
      </div>

      <div style={{ background: T.card, border: `1px solid ${T.rule}`, borderRadius: T.radius.lg, padding: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <Calendar size={15} color={T.ink2} />
          <span style={{ fontSize: 14, fontWeight: 700, color: T.ink, flex: 1 }}>Daily mock</span>
          {isSubject && <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.02em", padding: "2px 7px", borderRadius: 6, background: tone.bg, color: tone.fg }}>{subjectLabel}</span>}
        </div>
        <div style={{ fontSize: 12.5, lineHeight: "18px", color: T.ink3, marginBottom: 12 }}>A timed test{isSubject ? ` on ${subjectLabel}` : ""} — 45 seconds a question.</div>
        <button onClick={() => onGo("mocktest")} style={{ width: "100%", height: 40, borderRadius: 12, border: "none", background: T.ink, color: T.paper, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
          Start a test
        </button>
      </div>

      <div style={{ ...label, marginTop: 8 }}>Related in syllabus</div>
      <div>
        {canPractice && topic && <Row icon={ListChecks} title="Practice question on this" sub={`${topic} · uses one doubt`} onClick={onPractice} tone={{ bg: T.greenSoft, fg: T.green }} />}
        {formula && <Row icon={Sigma} title={`${formula.chapter} formulas`} sub={`${formula.year} PUC · ${formula.count} formulas`} onClick={() => onFormula(formula)} tone={{ bg: T.blueSoft, fg: T.blue }} />}
        {isSubject && <Row icon={Presentation} title={`${subjectLabel} · AI lecture`} sub="Video lessons by chapter" onClick={() => onGo("ailecture")} tone={{ bg: T.plumSoft, fg: T.plum }} />}
        {isSubject && <Row icon={BookMarked} title={`Important ${subjectLabel} topics`} sub="High-weightage chapters" onClick={() => onGo("topics")} />}
        <Row icon={Zap} title="Tricks & shortcuts" sub="Solve it faster in the exam" onClick={() => onGo("tricks")} />
        {revisionDue > 0 && <Row icon={Brain} title={`${revisionDue} topic${revisionDue === 1 ? "" : "s"} due for revision`} sub="Quick 3-question checks" onClick={() => onGo("revision")} tone={{ bg: T.redSoft, fg: T.red }} />}
      </div>
    </aside>
  );
}
