import { Brain, RotateCcw } from "lucide-react";
import { T } from "../theme.js";
import { Card, Tag, EmptyState } from "../ui/kit.jsx";

// Revision Reminders (REDESIGN_SPEC.md §5, page 9 #16): a summary card, then the due list with
// a "how fresh is this" bar and a Revise button (the existing 3-question recall check). Which
// topics are due still comes from App's analyzeTopicRecency (doubts, mock-test misses and past
// reviews; due after 3 days). There's no reminder delivery yet, so the design's daily-reminder
// toggle isn't shown.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };

function urgencyOf(days) {
  if (days >= 30) return { text: "Long overdue", color: T.red, bg: T.redSoft };
  if (days >= 14) return { text: "Overdue", color: T.red, bg: T.redSoft };
  if (days >= 7) return { text: "Due", color: T.goldDark, bg: T.goldSoft };
  return { text: "Coming up", color: T.ink3, bg: T.sunk };
}

// Fades from full to near-empty over ~3 weeks — a picture of "how long since", not a measured score.
const freshness = (days) => Math.max(0.06, Math.exp(-days / 10));

// A plain forgetting-curve sketch (illustration only): steady decay vs. a saw-tooth with reviews.
function CurveSketch() {
  return (
    <svg width="96" height="44" viewBox="0 0 96 44" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M2 6 C 20 26, 50 36, 94 40" fill="none" stroke={T.red} strokeWidth="1.6" strokeDasharray="3 3" />
      <path d="M2 6 C 10 16, 18 18, 24 18 L24 8 C 32 15, 40 17, 48 17 L48 8 C 58 13, 68 14, 74 14 L74 8 C 82 11, 88 12, 94 12" fill="none" stroke={T.green} strokeWidth="1.8" />
    </svg>
  );
}

export default function Revision({ due, onRevise }) {
  const overdue = due.filter((t) => t.daysSince >= 7).length;
  return (
    <div style={{ maxWidth: 640, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>Revision</h1>

      <Card style={{ padding: 16, display: "flex", alignItems: "center", gap: 12, marginBottom: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: T.font.display, fontSize: 22, lineHeight: "26px", fontWeight: 700, color: T.ink }}>
            {due.length === 0 ? "All caught up" : `${due.length} topic${due.length === 1 ? "" : "s"} due`}
          </div>
          <div style={{ fontSize: 12.5, lineHeight: "18px", color: T.ink3, marginTop: 3 }}>
            {due.length === 0 ? "Topics you haven't touched in 3+ days show up here." : `Spaced repetition · ${overdue ? `${overdue} overdue · ` : ""}a quick 3-question check each`}
          </div>
        </div>
        <CurveSketch />
      </Card>
      <div style={{ display: "flex", gap: 12, fontSize: 11, color: T.ink3, margin: "0 4px 16px" }}>
        <span><span style={{ color: T.red }}>- - -</span> without revision</span>
        <span><span style={{ color: T.green }}>——</span> with regular reviews</span>
      </div>

      {due.length === 0 ? (
        <EmptyState icon={Brain} text="Nothing due yet. As you ask doubts and take mock tests, iBuddie brings topics back just before you'd forget them." />
      ) : (
        <>
          <div style={{ ...label, margin: "0 2px 8px" }}>Due now</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {due.map((t) => {
              const u = urgencyOf(t.daysSince);
              const f = freshness(t.daysSince);
              return (
                <Card key={`${t.subject}|${t.topic}`} style={{ padding: 14 }}>
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 600, color: T.ink, marginBottom: 4 }}>{t.topic}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <Tag subject={t.subject} />
                        <Tag bg={u.bg} fg={u.color}>{u.text}</Tag>
                        <span style={{ fontSize: 12, color: T.ink3 }}>last studied {t.daysSince} day{t.daysSince === 1 ? "" : "s"} ago</span>
                      </div>
                    </div>
                    <button
                      onClick={() => onRevise(t.subject, t.topic)}
                      style={{ display: "inline-flex", alignItems: "center", gap: 5, height: 34, padding: "0 12px", borderRadius: 10, border: "none", background: T.ink, color: T.paper, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", flexShrink: 0 }}
                    >
                      <RotateCcw size={13} /> Revise
                    </button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }} title="How recently you studied this — fades the longer it's been">
                    <span style={{ fontSize: 11, color: T.ink3, width: 54 }}>Freshness</span>
                    <div style={{ flex: 1, height: 5, borderRadius: 9, background: T.sunk, overflow: "hidden" }}>
                      <div style={{ width: `${f * 100}%`, height: "100%", borderRadius: 9, background: f > 0.5 ? T.gold : T.red }} />
                    </div>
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
