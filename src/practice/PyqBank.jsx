import { FileQuestion, ChevronRight, ChevronLeft, ChevronDown, RotateCcw, Sparkles, Loader2, FileText, CalendarDays, BookOpen, AlertTriangle } from "lucide-react";
import { T } from "../theme.js";
import { Button, Chip, Segmented, Card, Tag, Option, EmptyState } from "../ui/kit.jsx";
import { paperLabel } from "../data/pyqChapters.js";
import { langLabel } from "../../lib/pyqPdfs.js";

// PYQ Bank (REDESIGN_SPEC.md §5, page 8 #10). The steps (browse → class/chapter or year →
// set → questions), the question generation and the stored papers all stay in App.jsx; this
// only draws them. Each question gets an "Ask iBuddie" link that opens the Doubt Desk with it.

const LETTERS = ["A", "B", "C", "D", "E", "F"];
const YEARS = [2026, 2025, 2024, 2023, 2022];
const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };

function Back({ onClick, children = "Back" }) {
  return (
    <button onClick={onClick} style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 40, padding: "0 6px 0 0", border: "none", background: "transparent", color: T.ink2, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
      <ChevronLeft size={17} /> {children}
    </button>
  );
}

function Way({ icon: Icon, title, tag, tagTone, text, onClick }) {
  return (
    <button onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", minHeight: 76, padding: "14px 16px", borderRadius: T.radius.lg, background: T.card, border: `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
      <span style={{ width: 40, height: 40, borderRadius: 12, background: tagTone.bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <Icon size={19} color={tagTone.fg} />
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 15, fontWeight: 600, color: T.ink }}>{title}</span>
          <Tag bg={tagTone.bg} fg={tagTone.fg}>{tag}</Tag>
        </span>
        <span style={{ display: "block", fontSize: 12.5, color: T.ink3, marginTop: 3, lineHeight: "18px" }}>{text}</span>
      </span>
      <ChevronRight size={17} color={T.ink3} />
    </button>
  );
}

export default function PyqBank(props) {
  const { isGeneral, subjects, onSubject, subjectLabel, exam, exams, onExam, step, setStep, browseMode, setBrowseMode, pucYear, setPucYear, chapters, onGenerate, selection, selectionType, setNumber, onSelectSet, hasPaper = () => true, pdfCatalog = null, paperSets = null, list, expanded, setExpanded, onAsk } = props;

  const header = (
    <div style={{ marginBottom: 14 }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>PYQ Bank</h1>
      <Segmented options={exams} value={exam} onChange={onExam} />
    </div>
  );

  if (isGeneral) {
    return (
      <div style={{ maxWidth: 620, margin: "0 auto", width: "100%" }}>
        {header}
        <EmptyState icon={FileQuestion} text="Pick a subject to see its past-year questions." />
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          {subjects.filter((s) => s.id !== "general").map((s) => <Chip key={s.id} onClick={() => onSubject(s.id)}>{s.label}</Chip>)}
        </div>
      </div>
    );
  }

  let body;
  if (step === "browse") {
    body = (
      <>
        <div style={{ ...label, marginBottom: 8 }}>{subjectLabel} · how do you want to practise?</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Way icon={BookOpen} title="By chapter" tag="AI generated" tagTone={{ bg: T.goldSoft, fg: T.goldDark }} text="Pick your class and a chapter" onClick={() => setStep("chapters")} />
          <Way icon={CalendarDays} title="By year" tag="Real papers" tagTone={{ bg: T.greenSoft, fg: T.green }} text="Real questions from one exam year and set" onClick={() => { setBrowseMode("questions"); setStep("years"); }} />
          <Way icon={FileText} title="Original PDF" tag="Exact paper" tagTone={{ bg: T.blueSoft, fg: T.blue }} text="The paper exactly as printed, opens in a new tab" onClick={() => { setBrowseMode("pdf"); setStep("years"); }} />
        </div>
      </>
    );
  } else if (step === "puc" || step === "chapters") {
    body = (
      <>
        <Back onClick={() => setStep("browse")} />
        <div style={{ ...label, margin: "6px 0 8px" }}>{subjectLabel} · choose a chapter</div>
        <Segmented options={[{ value: "2nd", label: "2nd PUC" }, { value: "1st", label: "1st PUC" }]} value={pucYear} onChange={(y) => { setPucYear(y); setStep("chapters"); }} size="sm" style={{ marginBottom: 10 }} />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {chapters.map((ch) => (
            <button key={ch} onClick={() => onGenerate("chapter", ch)} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 48, padding: "10px 14px", borderRadius: 12, background: T.card, border: `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit", textAlign: "left", fontSize: 14, color: T.ink }}>
              <span style={{ flex: 1 }}>{ch}</span>
              <ChevronRight size={16} color={T.ink3} />
            </button>
          ))}
        </div>
      </>
    );
  } else if (step === "years" || step === "sets") {
    const sets = step === "sets";
    const pdf = browseMode === "pdf";
    // Original PDFs: years and set codes come from the catalog (2023's codes look like "1E").
    // Real questions: sets come from the bank's catalog plus the papers bundled in the app.
    const years = pdf && pdfCatalog ? [...new Set([...YEARS, ...Object.keys(pdfCatalog).map(Number)])].sort((a, b) => b - a) : YEARS;
    const qSets = !pdf && sets && paperSets ? paperSets(selection) : {};
    const choices = sets ? (pdf ? Object.keys(pdfCatalog?.[selection]?.sets || {}) : Object.keys(qSets)) : years;
    const loading = pdf ? !pdfCatalog : !paperSets;
    const note = pdf && sets ? pdfCatalog?.[selection]?.note : null;
    body = (
      <>
        <Back onClick={() => setStep(sets ? "years" : "browse")} />
        <div style={{ ...label, margin: "6px 0 4px" }}>{subjectLabel} · {exam}{pdf ? " · original PDF" : ""}{sets ? ` · ${selection}` : ""}</div>
        <div style={{ fontSize: 18, fontWeight: 700, color: T.ink, margin: "0 0 4px" }}>{sets ? "Choose a set" : "Choose a year"}</div>
        <div style={{ fontSize: 13, color: T.ink3, marginBottom: 14 }}>
          {sets
            ? pdf ? `Opens that booklet's PDF in a new tab.${note ? ` ${selection}: ${note}.` : ""}` : "Questions that need a diagram are left out."
            : pdf ? "Opens the real, unprocessed paper." : "Real questions from that year's paper, where we have it."}
        </div>
        {loading ? (
          <div style={{ padding: 16, textAlign: "center" }}><Loader2 size={20} color={T.ink3} className="spin" /></div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {choices.map((v) => {
              const ready = sets ? hasPaper(selection, v) : hasPaper(String(v));
              return ready ? (
                <Button key={v} variant="ghost" onClick={() => (sets ? onSelectSet(v) : onGenerate("year", String(v)))} style={{ minWidth: 88 }}>
                  {sets ? (pdf ? pdfCatalog?.[selection]?.sets?.[v]?.label || `Set ${v}` : qSets[v] || `Set ${v}`) : v}
                </Button>
              ) : (
                <span key={v} aria-disabled="true" style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minWidth: 88, minHeight: 44, padding: "4px 12px", borderRadius: 12, border: `1px dashed ${T.rule}`, background: T.sunk, color: T.ink3, cursor: "default" }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>{sets ? `Set ${v}` : v}</span>
                  <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: "0.02em" }}>Available soon</span>
                </span>
              );
            })}
          </div>
        )}
      </>
    );
  } else if (step === "langs") {
    const set = pdfCatalog?.[selection]?.sets?.[setNumber];
    const langs = set?.langs || [];
    body = (
      <>
        <Back onClick={() => setStep("sets")} />
        <div style={{ ...label, margin: "6px 0 4px" }}>{subjectLabel} · {exam} · original PDF · {selection} · {set?.label || `Set ${setNumber}`}</div>
        <div style={{ fontSize: 18, fontWeight: 700, color: T.ink, margin: "0 0 4px" }}>Choose a language</div>
        <div style={{ fontSize: 13, color: T.ink3, marginBottom: 14 }}>Same paper. Bilingual versions print each question in English and the other language.</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {langs.map((l) => (
            <Button key={l} variant="ghost" onClick={() => onSelectSet(setNumber, l)} style={{ minWidth: 88 }}>
              {langLabel(l)}
            </Button>
          ))}
        </div>
      </>
    );
  } else if (step === "unavailable") {
    body = (
      <Card style={{ padding: 20, textAlign: "center" }}>
        <FileQuestion size={26} color={T.gold} />
        <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, margin: "10px 0 6px" }}>{exam} {selection}{setNumber ? ` set ${setNumber}` : ""} isn't added yet</div>
        <div style={{ fontSize: 13, color: T.ink3, marginBottom: 16, lineHeight: "19px" }}>
          {browseMode === "pdf" ? "We haven't uploaded this PDF yet." : `We haven't stored a real ${subjectLabel} paper for this one yet.`} Try another set or year, or practise by chapter.
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
          <Button variant="ghost" onClick={() => setStep("sets")}>Another set</Button>
          <Button variant="ghost" onClick={() => setStep("years")}>Another year</Button>
          <Button onClick={() => setStep("chapters")}>By chapter</Button>
        </div>
      </Card>
    );
  } else if (step === "loading") {
    body = (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, color: T.ink3, fontSize: 14, padding: "40px 0" }}>
        <Loader2 size={18} style={{ animation: "spin 1s linear infinite" }} /> Building {subjectLabel} questions…
      </div>
    );
  } else {
    const setName = setNumber ? paperSets?.(selection)?.[setNumber] || `Set ${setNumber}` : "";
    const where = selectionType === "chapter" ? selection : `${exam} ${selection}${setName ? ` · ${setName}` : ""}`;
    body = (
      <>
        <Back onClick={() => setStep(selectionType === "chapter" ? "chapters" : "years")}>Pick another</Back>
        <div style={{ fontSize: 17, fontWeight: 700, color: T.ink, margin: "4px 0 2px" }}>{where}</div>
        <div style={{ fontSize: 12.5, color: T.ink3, marginBottom: 14 }}>
          {list.length} questions · {selectionType !== "chapter" ? "from the real paper"
            : list.some((q) => q.paper) ? `real ${exam} questions on this chapter, each followed by a new one on the same idea`
            : `practice in the ${exam} pattern — no real ${exam} question on this chapter yet`} · tap one to see the answer and solution
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {list.map((q, qi) => {
            const isOpen = expanded === qi;
            return (
              <Card key={qi} style={{ padding: 0, overflow: "hidden" }}>
                <button onClick={() => setExpanded(isOpen ? null : qi)} style={{ display: "block", width: "100%", padding: "14px 14px 10px", border: "none", background: "transparent", cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
                  <span style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                    {selectionType === "chapter" ? (
                      <>
                        <Tag bg={T.goldSoft} fg={T.goldDark}>{pucYear} PUC</Tag>
                        {q.paper ? <Tag bg={T.greenSoft} fg={T.green}>Real · {paperLabel(q.paper, q.index)}</Tag>
                          : q.basedOn ? <Tag bg={T.blueSoft} fg={T.blue}>Based on {paperLabel(q.basedOn.paper, q.basedOn.index)}</Tag>
                          : <Tag bg={T.sunk} fg={T.ink2}>{exam} pattern · Practice</Tag>}
                      </>
                    ) : (
                      <Tag bg={T.greenSoft} fg={T.green}>{exam} {selection}{setName ? ` · ${setName}` : ""}{q.n ? ` · Q${q.n}` : ""}</Tag>
                    )}
                    <Tag subject={subjectLabel}>{subjectLabel}</Tag>
                    {q.difficulty && <Tag bg={T.sunk} fg={T.ink2}>{q.difficulty}</Tag>}
                    {q.type === "multi" && <Tag bg={T.sunk} fg={T.ink2}>One or more correct</Tag>}
                    {q.type === "numeric" && <Tag bg={T.sunk} fg={T.ink2}>Numerical answer</Tag>}
                  </span>
                  <span style={{ display: "block", fontSize: 14, lineHeight: "21px", color: T.ink }}>{q.question}</span>
                  {q.topic && <span style={{ display: "block", fontSize: 12, color: T.ink3, marginTop: 4 }}>{q.topic}</span>}
                </button>
                {isOpen && (
                  <div style={{ padding: "0 14px 12px" }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 10 }}>
                      {(q.options || []).map((opt, oi) => (
                        <Option key={oi} letter={LETTERS[oi]} disabled state={(q.type === "multi" ? q.correctIndices?.includes(oi) : oi === q.correctIndex) ? "correct" : undefined}>{opt}</Option>
                      ))}
                    </div>
                    {q.type === "numeric" && (
                      <div style={{ background: T.greenSoft, color: T.green, borderRadius: 10, padding: "10px 12px", marginBottom: 10, fontSize: 14, fontWeight: 700 }}>
                        Answer: {q.answer}
                        {q.accepted && <span style={{ display: "block", fontSize: 12, fontWeight: 500, marginTop: 2 }}>Any value from {q.accepted} was accepted</span>}
                        {!q.accepted && / to /.test(q.answer || "") && <span style={{ display: "block", fontSize: 12, fontWeight: 500, marginTop: 2 }}>Any value in this range was accepted</span>}
                      </div>
                    )}
                    {q.correctIndex === null && (
                      <div style={{ display: "flex", gap: 7, alignItems: "center", background: T.goldSoft, color: T.goldDark, borderRadius: 10, padding: "8px 12px", marginBottom: 10, fontSize: 12.5, fontWeight: 600 }}>
                        <AlertTriangle size={14} /> The answer isn't certain — see the note below
                      </div>
                    )}
                    <div style={{ background: T.paper, borderRadius: 10, padding: "10px 12px", borderLeft: `3px solid ${T.gold}` }}>
                      <div style={{ ...label, fontSize: 10, marginBottom: 6 }}>Step-by-step solution</div>
                      <div style={{ fontSize: 13, lineHeight: "20px", color: q.solution ? T.ink : T.ink3, whiteSpace: "pre-wrap" }}>{q.solution || "Answer from the official key. Tap Ask iBuddie for the full working."}</div>
                    </div>
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", borderTop: `1px solid ${T.rule}`, padding: "0 6px 0 14px" }}>
                  <span style={{ flex: 1, fontSize: 12, color: T.ink3 }}>{isOpen ? "Answer shown" : "Tap to see the answer"}</span>
                  <button onClick={() => onAsk(q)} style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 40, padding: "0 8px", border: "none", background: "transparent", color: T.goldDark, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                    <Sparkles size={13} /> Ask iBuddie
                  </button>
                  <ChevronDown size={15} color={T.ink3} style={{ transform: isOpen ? "rotate(180deg)" : "none", marginRight: 6 }} />
                </div>
              </Card>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <Button variant="ghost" onClick={() => onGenerate(selectionType, selection)} style={{ flex: 1 }}><RotateCcw size={15} /> New set of questions</Button>
        </div>
      </>
    );
  }

  return (
    <div style={{ maxWidth: 680, margin: "0 auto", width: "100%" }}>
      {header}
      {body}
    </div>
  );
}
