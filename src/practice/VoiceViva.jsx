import { Mic, Sparkles, Lock } from "lucide-react";
import { T } from "../theme.js";
import { Chip, Card } from "../ui/kit.jsx";

// Voice Viva setup (REDESIGN_SPEC.md §5, page 8 #11). Choosing the subject, topic and purpose
// and starting the call are unchanged; the live call itself is VoiceCallModal.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3, margin: "18px 0 8px" };

export default function VoiceViva({ subjects, setup, onSetup, purposes, canCall, onStart }) {
  return (
    <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>Voice Viva</h1>

      <Card style={{ padding: "14px 16px", borderLeft: `3px solid ${T.ink}`, borderRadius: "6px 16px 16px 6px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ width: 22, height: 22, borderRadius: 6, background: T.ink, display: "flex", alignItems: "center", justifyContent: "center" }}><Sparkles size={12} color={T.gold} /></span>
          <span style={{ ...label, margin: 0 }}>How it works</span>
        </div>
        <div style={{ fontSize: 15, lineHeight: "22px", fontWeight: 600, color: T.ink }}>
          iBuddie asks questions out loud, listens to your spoken answer, and follows up — a real oral exam, hands-free.
        </div>
      </Card>

      <div style={label}>Subject</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {subjects.filter((s) => s.id !== "general").map((s) => (
          <Chip key={s.id} variant={setup.subjectId === s.id ? "on" : undefined} onClick={() => onSetup({ subjectId: s.id })} style={{ height: 36 }}>
            <s.icon size={14} /> {s.label}
          </Chip>
        ))}
      </div>

      <div style={label}>Topic (optional)</div>
      <input
        type="text"
        value={setup.topic}
        onChange={(e) => onSetup({ topic: e.target.value })}
        placeholder="e.g. Current electricity"
        style={{ width: "100%", boxSizing: "border-box", height: 46, padding: "0 14px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 15, color: T.ink, fontFamily: "inherit" }}
      />

      <div style={label}>What's it for?</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {purposes.map((p) => (
          <Chip key={p.id} variant={setup.purpose === p.id ? "on" : undefined} onClick={() => onSetup({ purpose: p.id })} style={{ height: 36 }}>{p.label}</Chip>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, marginTop: 28 }}>
        <button
          onClick={onStart}
          aria-label="Start viva"
          style={{ width: 84, height: 84, borderRadius: "50%", border: "none", background: T.red, color: "#FFFFFF", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 0 0 10px ${T.redSoft}` }}
        >
          <Mic size={32} />
        </button>
        <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, marginTop: 6 }}>Start viva</div>
        <div style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 12, color: T.ink3, textAlign: "center" }}>
          {!canCall && <Lock size={12} />}
          {canCall ? "Live voice — answer in English or Kanglish" : "Included in every paid plan"}
        </div>
      </div>
    </div>
  );
}
