import { useEffect, useRef, useState } from "react";
import { CountUp, Skeleton, confetti } from "../ui/fx.jsx";
import { X, Timer, Flag, ChevronLeft, ChevronRight, LayoutGrid, Calendar, RotateCcw, Share2, Sparkles, Loader2, ChevronDown, ListChecks } from "lucide-react";
import { T } from "../theme.js";
import { Button, Segmented, Card, Tag, ProgressBar, Option, BottomSheet, EmptyState } from "../ui/kit.jsx";
import { SubjectChips } from "../topics/ImportantTopics.jsx";
import { examPattern, markingText } from "../../lib/examPatterns.js";

// Daily Mock Test and Chapter Tests (REDESIGN_SPEC.md §5, pages 7 and 11): setup, the test
// itself (with a question palette — a side panel on tablet/laptop, a bottom sheet on phones),
// and results. Both are timed and marked like the real exam (lib/examPatterns.js). Only the
// screens live here: generating, timing, scoring and saving stay in App.jsx.

const LETTERS = ["A", "B", "C", "D", "E", "F"];
const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const pctOf = (r) => Math.round((r.maxMarks ? Math.max(0, r.marks) / r.maxMarks : r.score / r.total) * 100);
const isChapterResult = (r) => r.kind === "chapter" || (r.kind == null && Boolean(r.chapter));
const textBlock = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" };

function fmtTime(s) {
  const m = Math.floor(Math.max(0, s) / 60);
  return `${m}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;
}

function Ring({ value, size = 104, stroke = 10, color = T.green, children }) {
  // Starts empty and fills to the score.
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(value)); return () => cancelAnimationFrame(id); }, [value]);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="ib-depth-pop" style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={T.sunk} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - Math.max(0, Math.min(1, shown)) * c} style={{ transition: "stroke-dashoffset 1.1s cubic-bezier(0.2, 0.8, 0.2, 1)" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>{children}</div>
    </div>
  );
}

// ---------- Setup ----------

// Title, exam switch and subject chips above the setup screen (phase 8: replaces the old
// app-wide subject/exam bar, which no other screen uses any more).
function SetupHeader({ title, exams, exam, onExam, subjects, subjectId, onSubject }) {
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>{title}</h1>
      {exams && <Segmented options={exams} value={exam} onChange={onExam} style={{ marginBottom: 12 }} />}
      <SubjectChips subjects={subjects} value={subjectId} onChange={onSubject} />
    </div>
  );
}

function Setup({ subjectLabel, exam, count, onCount, onStart, onFresh, freshLeft, history }) {
  const total = history.length;
  const avg = total ? Math.round(history.reduce((s, r) => s + pctOf(r), 0) / total) : 0;
  const best = total ? Math.max(...history.map(pctOf)) : 0;
  const thisWeek = history.filter((r) => Date.now() - r.ts < 7 * 86400000).length;
  const p = examPattern(exam);
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <div style={{ background: T.ink, color: T.paper, borderRadius: T.radius.xl, padding: 20, marginBottom: 18 }}>
        <div style={{ ...label, color: T.gold, marginBottom: 8 }}>Daily mock test · full syllabus</div>
        <div style={{ fontSize: 21, lineHeight: "26px", fontWeight: 600, marginBottom: 4 }}>{subjectLabel} · {exam}</div>
        <div style={{ fontSize: 13, color: "rgba(242,239,231,.72)" }}>{count} questions · {p.secondsPerQuestion} s each · {markingText(exam)}, like the real {exam} paper</div>
      </div>

      <div style={{ ...label, margin: "6px 0 8px" }}>Questions</div>
      <Segmented options={[5, 10, 15].map((n) => ({ value: n, label: String(n) }))} value={count} onChange={onCount} style={{ marginBottom: 16 }} />
      <Button full onClick={onStart} style={{ height: 50, fontSize: 15 }}>Start test</Button>
      {freshLeft != null && (
        <button
          onClick={onFresh}
          disabled={freshLeft <= 0}
          style={{ display: "block", margin: "10px auto 0", background: "none", border: "none", fontFamily: "inherit", fontSize: 13, color: freshLeft > 0 ? T.ink2 : T.ink3, textDecoration: freshLeft > 0 ? "underline" : "none", cursor: freshLeft > 0 ? "pointer" : "default" }}
        >
          {freshLeft > 0 ? `Or write me a fresh mock · ${freshLeft} left this month` : "No fresh mocks left this month"}
        </button>
      )}

      {total > 0 && (
        <>
          <div style={{ ...label, margin: "24px 0 8px" }}>Your tests</div>
          <Card style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", padding: "14px 6px", textAlign: "center" }}>
            {[[`${avg}%`, "Average"], [`${best}%`, "Best"], [String(thisWeek), "This week"]].map(([v, l]) => (
              <div key={l}>
                <div style={{ fontSize: 22, fontWeight: 700, color: T.ink, letterSpacing: "-0.02em" }}>{v}</div>
                <div style={{ fontSize: 11.5, color: T.ink3 }}>{l}</div>
              </div>
            ))}
          </Card>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
            {history.slice(0, 6).map((r, i) => {
              const p = pctOf(r);
              const tone = p >= 70 ? T.green : p >= 40 ? T.gold : T.red;
              return (
                <Card key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px" }}>
                  <Ring value={p / 100} size={40} stroke={4} color={tone}><span style={{ fontSize: 10.5, fontWeight: 700, color: T.ink }}>{p}%</span></Ring>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.subject}{r.chapter ? ` · ${r.chapter}` : ""}</div>
                    <div style={{ fontSize: 11.5, color: T.ink3 }}>{r.maxMarks ? `${r.marks}/${r.maxMarks} marks` : `${r.score}/${r.total}`} · {new Date(r.ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}{r.wrongTopics?.length ? ` · missed ${r.wrongTopics.slice(0, 2).join(", ")}` : ""}</div>
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- Chapter tests setup ----------

// Every chapter of the subject for one PUC year, with how the student has done on it. Tap one
// to start an exam-level test on just that chapter.
function ChapterSetup({ subjectLabel, exam, syllabus, history, onStartChapter }) {
  const [puc, setPuc] = useState("2nd");
  const [count, setCount] = useState(10);
  const chapters = syllabus[puc] || [];
  const p = examPattern(exam);
  const stats = {};
  for (const r of history) {
    if (!isChapterResult(r) || r.subject !== subjectLabel || !r.chapter) continue;
    const st = (stats[r.chapter] ||= { tries: 0, best: 0, last: 0 });
    st.tries += 1;
    st.best = Math.max(st.best, pctOf(r));
    st.last = Math.max(st.last, r.ts);
  }
  const done = chapters.filter((c) => stats[c]).length;
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <div style={{ background: T.ink, color: T.paper, borderRadius: T.radius.xl, padding: 20, marginBottom: 18 }}>
        <div style={{ ...label, color: T.gold, marginBottom: 8 }}>Chapter tests</div>
        <div style={{ fontSize: 21, lineHeight: "26px", fontWeight: 600, marginBottom: 4 }}>{subjectLabel} · {exam} level</div>
        <div style={{ fontSize: 13, color: "rgba(242,239,231,.72)" }}>One chapter at a time · {p.secondsPerQuestion} s a question · {markingText(exam)}</div>
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", marginBottom: 12 }}>
        <div style={{ flex: "1 1 180px" }}>
          <div style={{ ...label, margin: "0 0 8px" }}>Year</div>
          <Segmented options={[{ value: "2nd", label: "2nd PUC" }, { value: "1st", label: "1st PUC" }]} value={puc} onChange={setPuc} size="sm" />
        </div>
        <div style={{ flex: "1 1 140px" }}>
          <div style={{ ...label, margin: "0 0 8px" }}>Questions</div>
          <Segmented options={[10, 15].map((n) => ({ value: n, label: String(n) }))} value={count} onChange={setCount} size="sm" />
        </div>
      </div>
      <div style={{ fontSize: 12.5, color: T.ink3, margin: "0 0 8px" }}>{done} of {chapters.length} chapters tried</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {chapters.map((ch, i) => {
          const st = stats[ch];
          const tone = !st ? T.ink3 : st.best >= 70 ? T.green : st.best >= 40 ? T.goldDark : T.red;
          return (
            <button
              key={ch}
              onClick={() => onStartChapter(ch, puc, count)}
              style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 58, padding: "10px 14px", borderRadius: 14, border: `1px solid ${T.rule}`, background: T.card, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}
            >
              <span style={{ width: 30, height: 30, borderRadius: 9, background: T.sunk, color: T.ink2, fontFamily: T.font.mono, fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{String(i + 1).padStart(2, "0")}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: T.ink }}>{ch}</span>
                <span style={{ display: "block", fontSize: 12, color: T.ink3 }}>
                  {st ? `Best ${st.best}% · ${st.tries} test${st.tries === 1 ? "" : "s"} · last ${new Date(st.last).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : "Not tried yet"}
                </span>
              </span>
              {st ? <span style={{ fontFamily: T.font.mono, fontSize: 13, fontWeight: 700, color: tone }}>{st.best}%</span> : <ChevronRight size={16} color={T.ink3} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Active test ----------

function Palette({ questions, answers, flagged, current, onJump, onSubmit, compact }) {
  const answered = Object.keys(answers).length;
  return (
    <div>
      <div style={{ ...label, marginBottom: 10 }}>Question palette</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}>
        {questions.map((_, i) => {
          const isCur = i === current;
          const isAns = answers[i] !== undefined;
          const isFlag = flagged.has(i);
          return (
            <button
              key={i}
              onClick={() => onJump(i)}
              aria-label={`Question ${i + 1}`}
              style={{
                height: compact ? 44 : 38, borderRadius: 10, fontFamily: T.font.mono, fontSize: 13, fontWeight: 700, cursor: "pointer", position: "relative",
                background: isCur ? T.ink : isAns ? T.goldSoft : T.card, color: isCur ? T.paper : isAns ? T.goldDark : T.ink2,
                border: isFlag ? `2px solid ${T.plum}` : `1px solid ${isCur ? T.ink : T.rule2}`,
              }}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 5, margin: "12px 0", fontSize: 12, color: T.ink2 }}>
        {[[T.ink, "Current"], [T.goldSoft, "Answered"], [T.card, "Not answered"]].map(([c, t]) => (
          <span key={t} style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: 3, background: c, border: `1px solid ${T.rule2}` }} />{t}</span>
        ))}
        <span style={{ display: "flex", alignItems: "center", gap: 7 }}><span style={{ width: 11, height: 11, borderRadius: 3, border: `2px solid ${T.plum}` }} />Marked for review</span>
      </div>
      <Card style={{ padding: 12, background: T.paper, marginBottom: 12 }}>
        <div style={{ fontSize: 11.5, color: T.ink3 }}>Answered</div>
        <div style={{ fontSize: 20, fontWeight: 700, color: T.ink }}>{answered} / {questions.length}</div>
      </Card>
      <Button full onClick={onSubmit}>Submit test</Button>
    </div>
  );
}

function Active({ bp, subjectLabel, exam, test, onSelect, onJump, onSubmit, onQuit }) {
  const [flagged, setFlagged] = useState(() => new Set());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const q = test.questions[test.currentIndex];
  const n = test.questions.length;
  const last = test.currentIndex === n - 1;
  const urgent = test.timeLeft <= 30;
  const wide = bp !== "mobile";
  const grid = wide && q.options.every((o) => String(o).length <= 40);
  // Which way the question card turns: forwards for Next, backwards for Previous.
  const prevIndex = useRef(test.currentIndex);
  const turn = useRef("ib-qflip");
  if (prevIndex.current !== test.currentIndex) {
    turn.current = test.currentIndex < prevIndex.current ? "ib-qflip-back" : "ib-qflip";
    prevIndex.current = test.currentIndex;
  }
  const toggleFlag = () => setFlagged((prev) => {
    const next = new Set(prev);
    if (next.has(test.currentIndex)) next.delete(test.currentIndex);
    else next.add(test.currentIndex);
    return next;
  });
  const submit = () => {
    const left = n - Object.keys(test.answers).length;
    if (left > 0 && !window.confirm(`${left} question${left === 1 ? " is" : "s are"} not answered. Submit anyway?`)) return;
    onSubmit();
  };
  const palette = (
    <Palette questions={test.questions} answers={test.answers} flagged={flagged} current={test.currentIndex} compact={!wide}
      onJump={(i) => { onJump(i); setPaletteOpen(false); }} onSubmit={() => { setPaletteOpen(false); submit(); }} />
  );

  return (
    <div style={{ display: "flex", flex: 1, minHeight: 0, gap: 20 }}>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
        {/* Header: quit · title + counter · timer */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <button onClick={onQuit} aria-label="Quit test" style={{ width: 40, height: 40, borderRadius: 10, border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={20} color={T.ink} />
          </button>
          <div style={{ flex: 1, minWidth: 0, textAlign: wide ? "left" : "center" }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{test.kind === "chapter" ? `${test.chapter} · ${exam}` : `Daily mock · ${exam}`}</div>
            <div style={{ fontSize: 12, color: T.ink3 }}>Question {test.currentIndex + 1} of {n} · {markingText(exam)}</div>
          </div>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 30, padding: "0 10px", borderRadius: 999, fontFamily: T.font.mono, fontSize: 13, fontWeight: 700, background: urgent ? T.redSoft : T.sunk, color: urgent ? T.red : T.ink }}>
            <Timer size={14} /> {fmtTime(test.timeLeft)}
          </span>
        </div>
        {/* Progress strip: answered · current · not seen */}
        <div style={{ display: "flex", gap: 3, marginBottom: 16 }}>
          {test.questions.map((_, i) => (
            <span key={i} style={{ flex: 1, height: 4, borderRadius: 2, background: i === test.currentIndex ? T.ink : test.answers[i] !== undefined ? T.gold : flagged.has(i) ? T.plum : T.rule }} />
          ))}
        </div>

        <div key={test.currentIndex} className={turn.current} style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingBottom: 8 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
            <Tag subject={subjectLabel}>{subjectLabel}{q.topic ? ` · ${q.topic}` : ""}</Tag>
            {q.difficulty && <Tag>{q.difficulty}</Tag>}
          </div>
          <div style={{ fontFamily: T.font.display, fontSize: q.question.length > 220 ? 16.5 : 19, lineHeight: q.question.length > 220 ? "25px" : "27px", fontWeight: 600, color: T.ink, marginBottom: 18, ...textBlock }}>{q.question}</div>
          <div style={{ display: "grid", gridTemplateColumns: grid ? "1fr 1fr" : "1fr", gap: 9 }}>
            {q.options.map((opt, oi) => (
              <Option key={oi} letter={LETTERS[oi]} state={test.answers[test.currentIndex] === oi ? "selected" : undefined} className={test.answers[test.currentIndex] === oi ? "ib-pick" : undefined} onClick={() => onSelect(test.currentIndex, oi)}>
                <span style={textBlock}>{opt}</span>
              </Option>
            ))}
          </div>
          <button onClick={toggleFlag} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 40, marginTop: 8, padding: "0 4px", border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 13, color: flagged.has(test.currentIndex) ? T.plum : T.ink3, fontWeight: flagged.has(test.currentIndex) ? 600 : 400 }}>
            <Flag size={14} fill={flagged.has(test.currentIndex) ? T.plum : "none"} /> {flagged.has(test.currentIndex) ? "Marked for review" : "Mark for review"}
          </button>
        </div>

        {/* Bottom bar: back · palette (phones) · save & next / submit */}
        <div style={{ display: "flex", gap: 8, paddingTop: 10, borderTop: `1px solid ${T.rule}`, flexShrink: 0 }}>
          <Button variant="ghost" onClick={() => onJump(Math.max(0, test.currentIndex - 1))} disabled={test.currentIndex === 0} aria-label="Previous question" style={{ padding: "0 14px" }}>
            <ChevronLeft size={18} />{wide && " Previous"}
          </Button>
          {!wide && (
            <Button variant="ghost" onClick={() => setPaletteOpen(true)} style={{ padding: "0 14px" }}>
              <LayoutGrid size={16} /> Palette
            </Button>
          )}
          <span style={{ flex: 1 }} />
          {last ? (
            <Button onClick={submit}>Submit</Button>
          ) : (
            <Button onClick={() => onJump(test.currentIndex + 1)}>Save &amp; next <ChevronRight size={16} /></Button>
          )}
        </div>
      </div>

      {wide && (
        <aside style={{ width: 240, flexShrink: 0, borderLeft: `1px solid ${T.rule}`, paddingLeft: 20, overflowY: "auto" }}>{palette}</aside>
      )}
      {!wide && paletteOpen && <BottomSheet onClose={() => setPaletteOpen(false)}>{palette}</BottomSheet>}
    </div>
  );
}

// ---------- Results ----------

function Results({ subjectLabel, exam, test, history, onAgain, onRetry, onPractise }) {
  const [open, setOpen] = useState(null);
  const n = test.questions.length;
  const marked = test.maxMarks != null;
  const pct = marked ? Math.max(0, test.marks) / test.maxMarks : n ? test.score / n : 0;
  // A good score gets confetti; a perfect one gets more.
  useEffect(() => { if (pct >= 0.5) setTimeout(() => confetti({ count: pct >= 1 ? 180 : 110 }), 500); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const answeredCount = Object.keys(test.answers).length;
  const wrongCount = answeredCount - test.score;
  const tone = pct >= 0.7 ? T.green : pct >= 0.4 ? T.gold : T.red;
  const headline = pct >= 0.8 ? "Strong round!" : pct >= 0.5 ? "Good effort" : "Keep practising";
  // Compare with earlier attempts (history[0] is this one — App saves it on submit).
  const past = history.slice(1).filter((r) => (test.kind === "chapter" ? r.chapter === test.chapter : !isChapterResult(r)));
  const beat = past.filter((r) => pctOf(r) < Math.round(pct * 100)).length;
  const usedSec = Math.max(0, n * examPattern(exam).secondsPerQuestion - test.timeLeft);

  // Per-topic score, when questions carry a topic.
  const byTopic = {};
  test.questions.forEach((q, i) => {
    if (!q.topic) return;
    byTopic[q.topic] ||= { right: 0, total: 0 };
    byTopic[q.topic].total += 1;
    if (test.answers[i] === q.correctIndex) byTopic[q.topic].right += 1;
  });
  const topics = Object.entries(byTopic).sort((a, b) => a[1].right / a[1].total - b[1].right / b[1].total);
  const mistakes = test.questions.map((q, i) => ({ q, i })).filter(({ q, i }) => test.answers[i] !== q.correctIndex);
  const weak = [...new Set(mistakes.map(({ q }) => q.topic).filter(Boolean))];

  async function share() {
    const text = marked
      ? `I scored ${test.marks}/${test.maxMarks} on an iBuddie ${exam} ${subjectLabel} ${test.kind === "chapter" ? `chapter test (${test.chapter})` : "mock test"}.`
      : `I scored ${test.score}/${n} on an iBuddie ${subjectLabel} mock test.`;
    try {
      if (navigator.share) await navigator.share({ text, url: "https://ai.ibuddie.in" });
      else { await navigator.clipboard.writeText(`${text} https://ai.ibuddie.in`); alert("Copied — paste it anywhere to share."); }
    } catch { /* share sheet closed */ }
  }

  return (
    <div style={{ maxWidth: 620, margin: "0 auto", width: "100%" }}>
      <Card className="ib-tilt" style={{ position: "relative", display: "flex", alignItems: "center", gap: 18, padding: 18, marginBottom: 18, flexWrap: "wrap" }}>
        <Ring value={pct} color={tone}>
          <span style={{ fontSize: marked && String(test.maxMarks).length > 2 ? 21 : 26, fontWeight: 800, color: T.ink, letterSpacing: "-0.02em" }}><CountUp value={marked ? test.marks : test.score} />/{marked ? test.maxMarks : n}</span>
          <span style={{ fontSize: 11, color: T.ink3 }}>{marked ? "marks" : <CountUp value={`${Math.round(pct * 100)}%`} />}</span>
        </Ring>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontSize: 20, fontWeight: 700, color: T.ink, marginBottom: 4 }}>{headline}</div>
          <div style={{ fontSize: 13, color: T.ink2, lineHeight: "19px", marginBottom: 2 }}>
            {test.score} right · {wrongCount} wrong{wrongCount && examPattern(exam).wrong ? ` (${wrongCount * examPattern(exam).wrong} marks)` : ""} · {n - answeredCount} skipped
          </div>
          <div style={{ fontSize: 13, color: T.ink3, lineHeight: "19px" }}>
            {past.length > 0 ? `Better than ${beat} of your last ${past.length} test${past.length === 1 ? "" : "s"} · ` : ""}
            {fmtTime(usedSec)} taken
          </div>
        </div>
      </Card>

      {topics.length > 0 && (
        <>
          <div style={{ ...label, marginBottom: 8 }}>By topic</div>
          <Card style={{ padding: "12px 14px", marginBottom: 18, display: "flex", flexDirection: "column", gap: 12 }}>
            {topics.map(([t, s]) => {
              const v = s.right / s.total;
              return (
                <div key={t}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 5 }}>
                    <span style={{ fontWeight: 600, color: T.ink }}>{t}</span>
                    <span style={{ fontFamily: T.font.mono, color: T.ink3 }}>{s.right}/{s.total}</span>
                  </div>
                  <ProgressBar value={v} color={v >= 0.75 ? T.green : v >= 0.5 ? T.gold : T.red} />
                </div>
              );
            })}
          </Card>
        </>
      )}

      <div style={{ ...label, marginBottom: 8 }}>{mistakes.length ? "Review mistakes" : "All correct"}</div>
      {mistakes.length === 0 && <EmptyState icon={Sparkles} text="Every answer right. Try a longer test or a harder chapter next." />}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 18 }}>
        {mistakes.map(({ q, i }) => {
          const isOpen = open === i;
          const mine = test.answers[i];
          return (
            <div key={i} style={{ borderRadius: 14, border: `1px solid ${T.red}`, background: isOpen ? T.card : T.redSoft, overflow: "hidden" }}>
              <button onClick={() => setOpen(isOpen ? null : i)} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 52, padding: "10px 12px", border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                <span style={{ minWidth: 28, height: 24, borderRadius: 7, background: T.red, color: "#FFFFFF", fontFamily: T.font.mono, fontSize: 11.5, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{String(i + 1).padStart(2, "0")}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: isOpen ? "pre-wrap" : "nowrap" }}>{q.question}</span>
                <ChevronDown size={16} color={T.ink3} style={{ flexShrink: 0, transform: isOpen ? "rotate(180deg)" : "none" }} />
              </button>
              {isOpen && (
                <div style={{ padding: "0 12px 12px" }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 10 }}>
                    {q.options.map((opt, oi) => (
                      <Option key={oi} letter={LETTERS[oi]} disabled state={oi === q.correctIndex ? "correct" : oi === mine ? "wrong" : undefined}><span style={textBlock}>{opt}</span></Option>
                    ))}
                  </div>
                  {mine === undefined && <div style={{ fontSize: 12.5, color: T.red, marginBottom: 8 }}>Not answered</div>}
                  {q.explanation && <div style={{ fontSize: 13, lineHeight: "20px", color: T.ink2, background: T.paper, borderRadius: 10, padding: "10px 12px", ...textBlock }}>{q.explanation}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button variant="ghost" onClick={share} style={{ flex: "1 1 120px" }}><Share2 size={15} /> Share</Button>
        {weak.length > 0
          ? <Button onClick={() => onPractise(weak)} style={{ flex: "2 1 200px" }}>Practise weak topics</Button>
          : <Button onClick={test.kind === "chapter" ? onRetry : onAgain} style={{ flex: "2 1 200px" }}><RotateCcw size={15} /> {test.kind === "chapter" ? "Another test on this chapter" : "Take another test"}</Button>}
      </div>
      {test.kind === "chapter" && (
        <button onClick={onAgain} style={{ display: "block", margin: "8px auto 0", minHeight: 44, border: "none", background: "transparent", color: T.ink2, fontWeight: 600, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" }}>
          Back to all chapters
        </button>
      )}
      {weak.length > 0 && test.kind !== "chapter" && (
        <button onClick={onAgain} style={{ display: "block", margin: "8px auto 0", minHeight: 44, border: "none", background: "transparent", color: T.ink2, fontWeight: 600, fontSize: 13.5, cursor: "pointer", fontFamily: "inherit" }}>
          Take another test
        </button>
      )}
    </div>
  );
}

export default function MockTest(props) {
  const { bp, isGeneral, subjects, onSubject, subjectLabel, exam, test, variant } = props;
  const chapterPage = variant === "chapter";
  const header = <SetupHeader title={chapterPage ? "Chapter tests" : "Daily mock test"} exams={props.exams} exam={exam} onExam={props.onExam} subjects={subjects} subjectId={isGeneral ? "general" : props.subjectId} onSubject={onSubject} />;
  if (isGeneral) {
    return (
      <>
        {header}
        <EmptyState icon={chapterPage ? ListChecks : Calendar} text={`Pick a subject above for your ${chapterPage ? "chapter test" : "mock test"}.`} />
      </>
    );
  }
  const testExam = test.exam || exam;
  if (test.status === "loading") {
    return (
      <div style={{ margin: "auto", width: "100%", maxWidth: 620, display: "flex", flexDirection: "column", gap: 18 }}>
        <Card style={{ padding: 18 }}><Skeleton lines={4} /></Card>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: T.ink3, fontSize: 14 }}>
          <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} /> Building your {test.kind === "chapter" ? `${test.chapter} test` : `${subjectLabel} test`}…
        </div>
      </div>
    );
  }
  if (test.status === "active") {
    return <Active bp={bp} subjectLabel={subjectLabel} exam={testExam} test={test} onSelect={props.onSelect} onJump={props.onJump} onSubmit={props.onFinish} onQuit={props.onQuit} />;
  }
  if (test.status === "results") {
    return <Results subjectLabel={subjectLabel} exam={testExam} test={test} history={props.history} onAgain={props.onReset} onRetry={props.onRetryChapter} onPractise={props.onPractise} />;
  }
  if (chapterPage) {
    return (
      <>
        {header}
        <ChapterSetup subjectLabel={subjectLabel} exam={exam} syllabus={props.syllabus || {}} history={props.history} onStartChapter={props.onStartChapter} />
      </>
    );
  }
  return (
    <>
    {header}
    <Setup
      subjectLabel={subjectLabel} exam={exam} count={test.count} onCount={props.onCount}
      onStart={props.onStart} onFresh={props.onFresh} freshLeft={props.freshLeft} history={props.history.filter((r) => !isChapterResult(r))}
    />
    </>
  );
}
