import { ChevronRight, ArrowRight } from "lucide-react";
import { NAV } from "../nav.js";
import { T, SUBJECT } from "../theme.js";
import { FORMULA_BANK } from "../data/formulaBank.js";
import { renderFormula } from "../renderFormula.jsx";
import { CountUp } from "../ui/fx.jsx";
import Atom3D from "../ui/Atom3D.jsx";

// The landing page of the Practice, Lectures, Topics and Me tabs (REDESIGN_SPEC.md §3, pages
// 8–10): the group's features as tiles. No stats here yet — those come with each feature's
// own redesign and only when there's real data behind them. Practice shows this week's real
// mock-test numbers (from the saved attempts) and hides them when there are none. Topics shows
// a formula of the day (same for everyone on a given day) and how many revision topics are due.

const TONE = {
  practice: { bg: T.blueSoft, fg: T.blue },
  lectures: { bg: T.plumSoft, fg: T.plum },
  topics: { bg: T.greenSoft, fg: T.green },
  me: { bg: T.goldSoft, fg: T.goldDark },
};

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };

function Tile({ item, tone, note, dot, onClick }) {
  return (
    <button
      className="ib-lift ib-tilt"
      onClick={onClick}
      style={{
        display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 10, padding: 16, minHeight: 124, borderRadius: T.radius.lg,
        background: T.card, border: `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit", textAlign: "left", position: "relative",
      }}
    >
      <span className="ib-z2" style={{ width: 40, height: 40, borderRadius: 12, background: tone.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <item.icon size={20} color={tone.fg} strokeWidth={1.8} />
      </span>
      <span className="ib-z1">
        <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 15, fontWeight: 600, color: T.ink }}>
          {item.label}
          {dot && <span title="You have a class invite" style={{ width: 7, height: 7, borderRadius: "50%", background: "#D9720D" }} />}
        </span>
        <span style={{ display: "block", fontSize: 13, lineHeight: "18px", color: T.ink3, marginTop: 3 }}>{note || item.desc}</span>
      </span>
    </button>
  );
}

const ATOM = 104;

function Hero({ item, onClick }) {
  return (
    <div className="ib-hero ib-tilt" style={{ background: T.ink, borderRadius: T.radius.xl, padding: 20, color: T.paper, marginBottom: 12, "--glare": "rgba(255,255,255,0.16)" }}>
      <span className="ib-glare" />
      {/* 3D atom in the top corner; the text keeps clear of it. */}
      <Atom3D dark size={ATOM} className="ib-atom" style={{ position: "absolute", top: 2, right: 2 }} />
      <div style={{ ...label, color: T.gold, marginBottom: 8, position: "relative", paddingRight: ATOM - 14 }}>{item.label}</div>
      <div style={{ fontSize: 20, lineHeight: "26px", fontWeight: 600, marginBottom: 4, position: "relative", paddingRight: ATOM - 14 }}>Today's mock test</div>
      <div style={{ fontSize: 13, color: "rgba(242,239,231,0.72)", marginBottom: 16, position: "relative", paddingRight: ATOM - 14 }}>Pick a subject and a number of questions, then beat the clock.</div>
      <button
        className="ib-shine"
        onClick={onClick}
        style={{ width: "100%", minHeight: 44, borderRadius: T.radius.md, border: "none", background: T.gold, color: "#FFFFFF", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}
      >
        Start a test <ArrowRight size={16} />
      </button>
    </div>
  );
}

function WeekStats({ history }) {
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const week = (history || []).filter((r) => r.ts >= weekAgo && r.total > 0);
  if (week.length === 0) return null;
  const avg = Math.round((week.reduce((a, r) => a + r.score / r.total, 0) / week.length) * 100);
  const qs = week.reduce((a, r) => a + r.total, 0);
  const stats = [[week.length, week.length === 1 ? "test" : "tests"], [`${avg}%`, "avg score"], [qs, "questions"]];
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ ...label, marginBottom: 8 }}>This week</div>
      <div className="ib-stagger3d" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {stats.map(([v, l]) => (
          <div key={l} className="ib-tilt" style={{ position: "relative", background: T.card, border: `1px solid ${T.rule}`, borderRadius: T.radius.lg, padding: "12px 14px" }}>
            <div style={{ fontSize: 22, lineHeight: "26px", fontWeight: 700, color: T.ink, fontFamily: T.font.display }}><CountUp value={v} /></div>
            <div style={{ fontSize: 12, color: T.ink3 }}>{l}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Picks one formula from the curated bank per calendar day.
function formulaOfDay() {
  const all = [];
  for (const [subject, years] of Object.entries(FORMULA_BANK))
    for (const [year, chapters] of Object.entries(years))
      for (const [chapter, list] of Object.entries(chapters))
        for (const f of list) all.push({ subject, year, chapter, f });
  if (!all.length) return null;
  const d = new Date();
  return all[(d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate()) % all.length];
}

function FormulaOfDay({ onOpen }) {
  const pick = formulaOfDay();
  if (!pick) return null;
  return (
    <div style={{ marginTop: 20 }}>
      <div style={{ ...label, marginBottom: 8 }}>Formula of the day</div>
      <button
        onClick={() => onOpen?.(pick.subject, pick.year, pick.chapter)}
        className="ib-tilt"
        style={{ position: "relative", display: "block", width: "100%", textAlign: "left", padding: 16, borderRadius: T.radius.lg, background: T.card, border: `1px solid ${T.rule}`, cursor: "pointer", fontFamily: "inherit" }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", height: 20, padding: "0 7px", borderRadius: 6, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.02em", textTransform: "uppercase", background: (SUBJECT[pick.subject] || SUBJECT.General).bg, color: (SUBJECT[pick.subject] || SUBJECT.General).fg }}>{pick.subject} · {pick.chapter}</span>
        <span style={{ display: "block", fontFamily: T.font.mono, fontSize: 17, lineHeight: "26px", color: T.ink, margin: "10px 0 4px", overflowX: "auto" }}>{renderFormula(pick.f.formula)}</span>
        <span style={{ display: "block", fontSize: 13, color: T.ink3 }}>{pick.f.name}</span>
      </button>
    </div>
  );
}

// hubView: "practice" | "lectures" | "topicshub" | "me"
export default function Hub({ hubView, onGo, invites, planName, mockHistory, revisionDue = 0, formulaCount = 0, onFormulaOpen }) {
  const group = NAV.find((g) => g.hub === hubView);
  if (!group) return null;
  const tone = TONE[group.key];
  const items = group.key === "practice" ? group.items.slice(1) : group.items;
  const notes = {
    plans: planName ? `You're on ${planName}` : undefined,
    formulas: formulaCount ? `${formulaCount} formulas` : undefined,
    revision: revisionDue ? `${revisionDue} topic${revisionDue === 1 ? "" : "s"} due` : undefined,
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "6px 2px 24px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <h1 style={{ fontSize: 28, lineHeight: "32px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "6px 0 16px" }}>{group.label}</h1>
        {group.key === "practice" && <Hero item={group.items[0]} onClick={() => onGo(group.items[0].key)} />}
        {group.key === "practice" && <WeekStats history={mockHistory} />}
        <div className="ib-stagger3d" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 12 }}>
          {items.map((item) => (
            <Tile key={item.key} item={item} tone={tone} note={notes[item.key]} dot={item.key === "college" && invites > 0} onClick={() => onGo(item.key)} />
          ))}
        </div>
        {group.key === "topics" && <FormulaOfDay onOpen={onFormulaOpen} />}
        {group.key === "me" && (
          <div style={{ marginTop: 20 }}>
            <div style={{ ...label, marginBottom: 8 }}>Also in Me</div>
            {[["report", "Report a problem"], ["reports", "My reports"]].map(([key, text]) => (
              <button
                key={key}
                onClick={() => onGo(key)}
                style={{ display: "flex", alignItems: "center", width: "100%", minHeight: 48, padding: "0 4px", border: "none", borderBottom: `1px solid ${T.rule}`, background: "transparent", cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: T.ink, textAlign: "left" }}
              >
                <span style={{ flex: 1 }}>{text}</span>
                <ChevronRight size={16} color={T.ink3} />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
