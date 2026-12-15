import { Flame, ChevronRight, Calendar, Presentation } from "lucide-react";
import { T, SUBJECT } from "../theme.js";
import { Chip, Segmented, Card, ProgressBar } from "../ui/kit.jsx";

// Doubt Desk before the first question (REDESIGN_SPEC.md §5, page 6 #2): greeting, exam and
// subject, streak + today's doubt allowance, shortcuts, and example questions to start from.
// Every number here is the student's real data; nothing is filled in for show.

// Example questions per subject. Tapping one puts it in the ask box (it isn't sent).
const TRY_ASKING = {
  general: ["How do I make a study timetable for the last 30 days?", "Explain the difference between speed and velocity"],
  physics: ["Why is the sky blue? (Rayleigh scattering)", "A convex lens has f = 20 cm, object at 30 cm. Where is the image?"],
  chemistry: ["Explain SN1 vs SN2 with one example", "Why is the bond angle of water 104.5°?"],
  biology: ["Why are mitochondria called the powerhouse of the cell?", "Make a table comparing mitosis and meiosis"],
  math: ["Integrate x·eˣ using integration by parts", "When do I use permutations vs combinations?"],
};

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3, margin: "20px 0 8px" };

function Shortcut({ icon: Icon, tone, title, note, onClick }) {
  return (
    <button onClick={onClick} style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start", padding: 14, minHeight: 92, borderRadius: T.radius.lg, background: T.card, border: `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit", textAlign: "left" }}>
      <Icon size={18} color={tone} />
      <span>
        <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: T.ink }}>{title}</span>
        <span style={{ display: "block", fontSize: 12, color: T.ink3, marginTop: 2 }}>{note}</span>
      </span>
    </button>
  );
}

// usage: { remaining, limit, modelLabel, periodWord } — limit Infinity means unlimited.
export default function DoubtHome({ name, tagline, exam, exams, onExam, subject, subjects, onSubject, streak, usage, onUpgrade, onGo, onPrompt, compact, genius }) {
  const firstName = (name || "").trim().split(/\s+/)[0];
  const unlimited = usage.limit === Infinity;
  const prompts = TRY_ASKING[subject] || TRY_ASKING.general;
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: compact ? "2px 2px 12px" : "4px 4px 16px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <h1 style={{ fontFamily: T.font.display, fontSize: compact ? 26 : 28, lineHeight: compact ? "30px" : "32px", fontWeight: 700, letterSpacing: "-0.02em", margin: "4px 0 16px", color: T.ink }}>
          {firstName ? `Hey, ${firstName}!` : "Hey there!"}
          <span style={{ display: "block", color: T.ink3 }}>What's the doubt today?</span>
        </h1>
        {tagline && <div style={{ fontSize: 12.5, color: T.ink3, margin: "-8px 0 14px", fontWeight: 500 }}>{tagline}</div>}

        <Segmented options={exams} value={exam} onChange={onExam} style={{ marginBottom: 10 }} />
        <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2, margin: "0 -2px", WebkitOverflowScrolling: "touch" }}>
          {subjects.map((s) => (
            <Chip key={s.id} variant={subject === s.id ? "on" : undefined} onClick={() => onSubject(s.id)}>
              {s.id === "general" ? "All subjects" : s.label}
            </Chip>
          ))}
        </div>

        <Card style={{ display: "flex", alignItems: "center", gap: 12, padding: 14, marginTop: 14 }}>
          <span style={{ width: 40, height: 40, borderRadius: 12, background: T.goldSoft, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
            <Flame size={19} color={streak > 0 ? "#D9720D" : T.gold} fill={streak > 0 ? "#D9720D" : "none"} />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>
              {streak > 0 ? `${streak}-day streak` : "Ask a doubt to start your streak"}
            </div>
            <div style={{ fontSize: 12.5, color: T.ink3, margin: "2px 0 7px" }}>
              {unlimited
                ? `Unlimited doubts on ${usage.modelLabel}`
                : usage.limit === 0
                  ? `${usage.modelLabel} isn't in your plan — pick another mode below`
                  : `${usage.remaining} of ${usage.limit} ${usage.modelLabel} doubts left ${usage.periodWord || ""}`.trim()}
            </div>
            {!unlimited && usage.limit > 0 && <ProgressBar value={usage.remaining / usage.limit} />}
          </div>
          {onUpgrade && !unlimited && (
            <button onClick={onUpgrade} style={{ border: "none", background: "transparent", color: T.goldDark, fontSize: 12.5, fontWeight: 700, cursor: "pointer", fontFamily: "inherit", padding: "10px 4px", flexShrink: 0 }}>
              Upgrade
            </button>
          )}
        </Card>
        {genius}

        <div style={label}>Continue studying</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Shortcut icon={Calendar} tone={SUBJECT.Physics.fg} title="Daily mock" note="A timed test on your subject" onClick={() => onGo("mocktest")} />
          <Shortcut icon={Presentation} tone={SUBJECT.Mathematics.fg} title="AI Lecture" note="Video lessons by chapter" onClick={() => onGo("ailecture")} />
        </div>

        <div style={label}>Try asking</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {prompts.map((p) => (
            <button key={p} onClick={() => onPrompt(p)} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 46, padding: "10px 14px", borderRadius: 12, background: T.card, border: `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit", fontSize: 13.5, color: T.ink, textAlign: "left" }}>
              <span style={{ flex: 1 }}>{p}</span>
              <ChevronRight size={16} color={T.ink3} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
