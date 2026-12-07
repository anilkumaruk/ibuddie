import { Timer, Target, X, Pause, Play, Square, MessageSquare, Flame } from "lucide-react";
import { T } from "../theme.js";
import { Chip, Card, Button, Segmented } from "../ui/kit.jsx";

// Study With Me (REDESIGN_SPEC.md §5, page 10 #17). Setup stays light; a running session is a
// dark focus mode — full screen on phones, a dark panel on tablet/laptop — with a gold ring,
// the countdown, and End / Pause / Ask-mentor controls. The countdown, XP and "keeps running
// when you leave" behaviour are App's, unchanged (pause just stops the tick). The design's live
// student count and ambient sounds have nothing real behind them yet, so they're not shown.

const DURATIONS = [15, 30, 45, 60];
const PAPER = "#F2EFE7";
const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase" };

function fmtClock(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

function Ring({ value, size, children }) {
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div style={{ position: "relative", width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(242,239,231,.12)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={T.gold} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value)} style={{ transition: "stroke-dashoffset 1s linear" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>{children}</div>
    </div>
  );
}

function RoundBtn({ onClick, label: aria, big, children }) {
  return (
    <button
      onClick={onClick}
      aria-label={aria}
      title={aria}
      style={{
        width: big ? 84 : 52, height: big ? 84 : 52, borderRadius: "50%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
        border: big ? "none" : "1.5px solid rgba(242,239,231,.28)", background: big ? T.gold : "transparent", color: big ? "#FFFFFF" : PAPER,
      }}
    >
      {children}
    </button>
  );
}

function Focus({ bp, session, subjectLabel, streak, onPause, onEnd, onAsk, onClose }) {
  const total = session.durationMinutes * 60;
  const progress = total ? (total - session.secondsLeft) / total : 0;
  const phone = bp === "mobile";
  return (
    <div
      style={{
        ...(phone
          ? { position: "fixed", inset: 0, zIndex: 80, paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }
          : { flex: 1, minHeight: 0, borderRadius: 18 }),
        background: T.ink, color: PAPER, display: "flex", flexDirection: "column", overflowY: "auto",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 12px 0" }}>
        <button onClick={onClose} aria-label="Minimise — the timer keeps running" title="Minimise — the timer keeps running" style={{ width: 44, height: 44, border: "none", background: "transparent", color: PAPER, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <X size={22} />
        </button>
        <div style={{ flex: 1, textAlign: "center", fontSize: 15, fontWeight: 600 }}>Study With Me</div>
        <div style={{ width: 44 }} />
      </div>

      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 26, padding: "16px 20px 28px" }}>
        <div style={{ textAlign: "center" }}>
          <div style={{ ...label, color: T.gold, marginBottom: 6 }}>Focus{session.paused ? " · paused" : ""} · {session.durationMinutes} min</div>
          <div style={{ fontSize: 15, color: "rgba(242,239,231,.85)" }}>{subjectLabel}{session.topic ? ` — ${session.topic}` : ""}</div>
        </div>

        <Ring value={progress} size={phone ? 236 : 260}>
          <div style={{ fontFamily: T.font.display, fontSize: phone ? 54 : 60, lineHeight: 1, fontWeight: 700, letterSpacing: "-0.03em", fontVariantNumeric: "tabular-nums", opacity: session.paused ? 0.55 : 1 }}>
            {fmtClock(session.secondsLeft)}
          </div>
          <div style={{ fontSize: 12, color: "rgba(242,239,231,.6)", marginTop: 8 }}>of {fmtClock(total)}</div>
        </Ring>

        <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
          <RoundBtn onClick={onEnd} label="End session early"><Square size={18} /></RoundBtn>
          <RoundBtn big onClick={onPause} label={session.paused ? "Resume" : "Pause"}>
            {session.paused ? <Play size={30} fill="#FFFFFF" style={{ marginLeft: 3 }} /> : <Pause size={30} fill="#FFFFFF" />}
          </RoundBtn>
          <RoundBtn onClick={onAsk} label="Stuck? Ask the mentor"><MessageSquare size={19} /></RoundBtn>
        </div>

        {streak > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "rgba(242,239,231,.65)" }}>
            <Flame size={14} color={T.gold} /> {streak}-day streak
          </div>
        )}
      </div>
    </div>
  );
}

export default function StudyWithMe({ bp, session, subjects, mission, streak, onSession, onStart, onPause, onEnd, onReset, onAsk, onClose }) {
  const subject = subjects.find((s) => s.id === session.subjectId) || subjects[1];

  if (session.status === "active") {
    return <Focus bp={bp} session={session} subjectLabel={subject.label} streak={streak} onPause={onPause} onEnd={onEnd} onAsk={onAsk} onClose={onClose} />;
  }

  if (session.status === "complete") {
    return (
      <div style={{ maxWidth: 420, margin: "auto", width: "100%", textAlign: "center", padding: "24px 0" }}>
        <div style={{ width: 64, height: 64, borderRadius: "50%", background: T.goldSoft, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 14px" }}>
          <Timer size={28} color={T.goldDark} />
        </div>
        <div style={{ fontFamily: T.font.display, fontSize: 24, fontWeight: 700, color: T.ink, marginBottom: 16 }}>Session complete</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
          <Card style={{ padding: 14 }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: T.green }}>+{Math.round(session.durationMinutes * (5 / 3))} XP</div>
            <div style={{ fontSize: 12, color: T.ink3 }}>earned</div>
          </Card>
          <Card style={{ padding: 14 }}>
            <div style={{ fontSize: 22, fontWeight: 700, color: T.ink }}>{session.durationMinutes} min</div>
            <div style={{ fontSize: 12, color: T.ink3 }}>focused</div>
          </Card>
        </div>
        <Button full onClick={onReset}><Timer size={16} /> Start another session</Button>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 520, margin: "0 auto", width: "100%" }}>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 4px" }}>Study With Me</h1>
      <div style={{ fontSize: 13.5, color: T.ink3, marginBottom: 16 }}>A focus timer that keeps going while you study — ask the mentor anytime you're stuck.</div>

      {mission && (
        <button
          onClick={() => onSession({ subjectId: mission.subjectId || session.subjectId, topic: mission.topic })}
          style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 14, background: T.goldSoft, border: "1px solid #E5CF91", marginBottom: 18, cursor: "pointer", fontFamily: "inherit" }}
        >
          <Target size={20} color={T.goldDark} style={{ flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...label, fontSize: 10.5, color: T.goldDark }}>From today's plan</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{mission.subject} — {mission.topic}</div>
          </div>
          <span style={{ fontSize: 12.5, color: T.goldDark, fontWeight: 700, flexShrink: 0 }}>Use this</span>
        </button>
      )}

      <div style={{ ...label, color: T.ink3, margin: "0 0 8px" }}>Subject</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 16 }}>
        {subjects.filter((s) => s.id !== "general").map((s) => (
          <Chip key={s.id} variant={session.subjectId === s.id ? "on" : undefined} onClick={() => onSession({ subjectId: s.id })} style={{ height: 36 }}>
            <s.icon size={14} /> {s.label}
          </Chip>
        ))}
      </div>

      <div style={{ ...label, color: T.ink3, margin: "0 0 8px" }}>What are you studying?</div>
      <input
        type="text"
        value={session.topic}
        onChange={(e) => onSession({ topic: e.target.value })}
        placeholder="e.g. Current electricity"
        style={{ width: "100%", boxSizing: "border-box", height: 46, padding: "0 14px", borderRadius: 12, border: `1px solid ${T.rule2}`, background: T.card, fontSize: 15, color: T.ink, fontFamily: "inherit", marginBottom: 16 }}
      />

      <div style={{ ...label, color: T.ink3, margin: "0 0 8px" }}>Session length</div>
      <Segmented options={DURATIONS.map((m) => ({ value: m, label: `${m} min` }))} value={session.durationMinutes} onChange={(m) => onSession({ durationMinutes: m })} style={{ marginBottom: 22 }} />

      <Button full onClick={onStart} style={{ height: 50, fontSize: 15 }}><Timer size={17} /> Start focus session</Button>
    </div>
  );
}
