import { BookMarked, RotateCcw, MessageSquare, PlayCircle } from "lucide-react";
import { T } from "../theme.js";
import { Segmented, Chip, Card, Tag, Button, EmptyState, ProgressBar } from "../ui/kit.jsx";

// Important Topics (REDESIGN_SPEC.md §5, page 7 #7): PUC toggle and subject chips on top, then
// one card per chapter with a weightage tag, a weightage bar (only when the API gives a
// number or High/Medium/Low), and why-it-matters text per topic. Data still comes from
// /api/important-topics through App's generateTopics, unchanged.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const YEARS = [{ value: "2nd", label: "2nd PUC" }, { value: "1st", label: "1st PUC" }];

// "High · 12%" → bar 0.8 (High) or the %, scaled so 15% fills the bar. Unknown → null (no bar).
function weightOf(w) {
  if (!w) return null;
  const pct = String(w).match(/(\d+(?:\.\d+)?)\s*%/);
  if (pct) return Math.min(1, parseFloat(pct[1]) / 15);
  if (/high/i.test(w)) return 0.85;
  if (/med/i.test(w)) return 0.55;
  if (/low/i.test(w)) return 0.3;
  return null;
}

export function SubjectChips({ subjects, value, onChange, only }) {
  return (
    <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2, marginBottom: 14, scrollbarWidth: "none" }}>
      {subjects.filter((s) => s.id !== "general" && (!only || only.includes(s.label))).map((s) => (
        <Chip key={s.id} variant={value === s.id ? "on" : undefined} onClick={() => onChange(s.id)} style={{ flexShrink: 0 }}>
          <s.icon size={14} /> {s.label}
        </Chip>
      ))}
    </div>
  );
}

export default function ImportantTopics({ subjects, subjectId, onSubject, subjectLabel, exam, pucYear, onPucYear, state, onGenerate, onReset, onPractise, onWatch }) {
  const isGeneral = subjectId === "general";
  return (
    <div style={{ maxWidth: 720, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>Important topics</h1>
      <Segmented options={YEARS} value={pucYear} onChange={(y) => { onPucYear(y); onReset(); }} style={{ marginBottom: 12 }} />
      <SubjectChips subjects={subjects} value={subjectId} onChange={(id) => { onSubject(id); onReset(); }} />

      {isGeneral ? (
        <EmptyState icon={BookMarked} text="Pick a subject above to see its highest-yield chapters." />
      ) : state.status === "setup" ? (
        <Card style={{ padding: 20, textAlign: "center" }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, marginBottom: 4 }}>{subjectLabel} · {pucYear} PUC</div>
          <div style={{ fontSize: 13.5, lineHeight: "20px", color: T.ink3, marginBottom: 16 }}>The chapters that carry the most marks in {exam}, what to focus on in each, and practice questions in the exam's style.</div>
          <Button onClick={onGenerate}><BookMarked size={16} /> Show important topics</Button>
        </Card>
      ) : state.status === "loading" ? (
        <EmptyState text={`Finding the highest-yield ${subjectLabel} topics…`} />
      ) : (
        <>
          <div style={{ ...label, margin: "4px 2px 10px" }}>{subjectLabel} · {exam} · highest weightage first</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {state.list.map((ch, ci) => {
              const weight = weightOf(ch.weightage);
              const high = /high/i.test(ch.weightage || "") || (weight ?? 0) >= 0.7;
              const questions = (ch.topics || []).flatMap((t) => t.sampleQuestions || []);
              return (
                <Card key={ci} style={{ padding: 16 }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ ...label, fontSize: 10.5 }}>CH {String(ci + 1).padStart(2, "0")}</div>
                      <div style={{ fontSize: 16, lineHeight: "21px", fontWeight: 700, color: T.ink, marginTop: 2 }}>{ch.chapter}</div>
                    </div>
                    {ch.weightage && <Tag bg={high ? T.goldSoft : T.plumSoft} fg={high ? T.goldDark : T.plum} style={{ height: "auto", minHeight: 20, whiteSpace: "normal", maxWidth: 140, textAlign: "right", padding: "2px 7px" }}>{ch.weightage}</Tag>}
                  </div>
                  {weight != null && <ProgressBar value={weight} style={{ margin: "10px 0 4px" }} />}

                  <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
                    {(ch.topics || []).map((t, ti) => (
                      <div key={ti}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, marginBottom: 2 }}>{t.topic}</div>
                        {t.why && <div style={{ fontSize: 13, lineHeight: "19px", color: T.ink2 }}>{t.why}</div>}
                        {t.focus && <div style={{ fontSize: 12.5, lineHeight: "18px", color: T.ink3, marginTop: 3 }}><b style={{ color: T.ink2, fontWeight: 600 }}>Focus on:</b> {t.focus}</div>}
                      </div>
                    ))}
                  </div>

                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 14 }}>
                    {questions.length > 0 && (
                      <Chip onClick={() => onPractise(ch.chapter, questions)} style={{ height: 32, fontSize: 12.5 }}>
                        <MessageSquare size={13} /> {questions.length} practice Qs
                      </Chip>
                    )}
                    <Chip onClick={onWatch} style={{ height: 32, fontSize: 12.5 }}>
                      <PlayCircle size={13} /> Watch lecture
                    </Chip>
                  </div>
                </Card>
              );
            })}
          </div>
          <Button variant="ghost" full onClick={onReset} style={{ marginTop: 14 }}><RotateCcw size={15} /> Regenerate</Button>
        </>
      )}
    </div>
  );
}
