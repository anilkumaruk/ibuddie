import { TrendingUp, Info } from "lucide-react";
import { T } from "../theme.js";
import { Segmented, Card, EmptyState } from "../ui/kit.jsx";
import { predictNeetRank, predictJeeRank, predictKcetRank } from "../data/rankData.js";

// Rank Predictor (REDESIGN_SPEC.md §5, page 8 #12): exam switch, a score card with a slider,
// and a dark result card clearly marked as an estimate. The rank tables and their caveats
// are unchanged (src/data/rankData.js). There's no college-admission data yet, so the
// design's college-chances list isn't shown.

const MAX = { NEET: 720, JEE: 300, KCET: 180 };
const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase" };
const fmt = (n) => n.toLocaleString("en-IN");

function ScoreCard({ title, value, onChange, max, step = 1, suffix }) {
  const num = parseFloat(value);
  const sliderVal = Number.isFinite(num) ? Math.min(Math.max(num, 0), max) : 0;
  return (
    <Card style={{ padding: 16, marginBottom: 10 }}>
      <div style={{ ...label, color: T.ink3, marginBottom: 8 }}>{title}</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, marginBottom: 10 }}>
        <input
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="0"
          aria-label={title}
          style={{ width: 130, border: "none", outline: "none", background: "transparent", fontFamily: T.font.display, fontSize: 40, lineHeight: "44px", fontWeight: 700, letterSpacing: "-0.03em", color: T.ink, padding: 0 }}
        />
        <span style={{ fontSize: 15, color: T.ink3 }}>{suffix}</span>
      </div>
      <input type="range" min={0} max={max} step={step} value={sliderVal} onChange={(e) => onChange(e.target.value)} aria-label={`${title} slider`} style={{ width: "100%", accentColor: T.ink, height: 28 }} />
    </Card>
  );
}

export default function RankPredictor({ exam, exams, onExam, marks, onMarks, puc, onPuc }) {
  const header = (
    <>
      <h1 style={{ fontFamily: T.font.display, fontSize: 26, lineHeight: "30px", fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, margin: "2px 0 12px" }}>Rank Predictor</h1>
      <Segmented options={exams} value={exam} onChange={onExam} style={{ marginBottom: 14 }} />
    </>
  );
  if (!MAX[exam]) {
    return (
      <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
        {header}
        <EmptyState icon={TrendingUp} text="Board exams don't have an all-India rank. Switch to NEET, JEE or KCET above." />
      </div>
    );
  }

  const m = parseFloat(marks);
  const p = parseFloat(puc);
  const hasMarks = Number.isFinite(m) && m >= 0;
  let ranges = null; // [{ label, range }]
  let note = "";
  let combined = null;
  if (hasMarks) {
    if (exam === "NEET") {
      const d = predictNeetRank(Math.min(m, 720));
      ranges = [d.y2025 && { label: "If the paper is hard (like 2025)", range: d.y2025 }, d.y2024 && { label: "If the paper is easier (like 2024)", range: d.y2024 }].filter(Boolean);
      note = `The two ranges really are that far apart: ${m} marks meant very different ranks in 2024 and 2025 because the papers were so different in difficulty.`;
    } else if (exam === "JEE") {
      const d = predictJeeRank(Math.min(m, 300));
      ranges = d ? [{ label: "Estimated rank", range: d }] : [];
      note = "JEE Main uses normalised percentiles and NTA doesn't publish a marks-to-rank table. This comes from third-party data that disagreed by 40–80 marks at the same percentile, so treat it as a rough zone.";
    } else if (Number.isFinite(p) && p >= 0 && p <= 100) {
      const d = predictKcetRank(Math.min(m, 180), p);
      combined = d.combined;
      ranges = d.range ? [{ label: "Estimated rank", range: d.range }] : [];
      note = "Uses KEA's 50:50 formula (KCET marks + 2nd PUC PCM %), calibrated on 2025 KCET data (~3 lakh candidates). Board-mark normalisation can shift this a little.";
    }
  }

  return (
    <div style={{ maxWidth: 560, margin: "0 auto", width: "100%" }}>
      {header}
      <ScoreCard title={`Your expected ${exam} score`} value={marks} onChange={onMarks} max={MAX[exam]} suffix={`/ ${MAX[exam]}`} />
      {exam === "KCET" && (
        <>
          <ScoreCard title="Your 2nd PUC PCM %" value={puc} onChange={onPuc} max={100} step={0.5} suffix="%" />
          <div style={{ fontSize: 12, color: T.ink3, lineHeight: "17px", margin: "-2px 2px 10px" }}>KCET rank uses 50% KCET marks + 50% your 2nd PUC PCM %, so both are needed.</div>
        </>
      )}

      {ranges && ranges.length > 0 && (
        <div style={{ background: T.ink, color: T.paper, borderRadius: T.radius.xl, padding: 18, marginTop: 4 }}>
          <div style={{ ...label, color: T.gold, marginBottom: 10 }}>Predicted {exam === "NEET" ? "all-India rank" : "rank"}</div>
          {ranges.map((r) => (
            <div key={r.label} style={{ marginBottom: 10 }}>
              {ranges.length > 1 && <div style={{ fontSize: 12, color: "rgba(242,239,231,.7)", marginBottom: 2 }}>{r.label}</div>}
              <div style={{ fontFamily: T.font.display, fontSize: ranges.length > 1 ? 26 : 32, lineHeight: 1.15, fontWeight: 700, letterSpacing: "-0.02em" }}>{fmt(r.range[0])} – {fmt(r.range[1])}</div>
            </div>
          ))}
          {combined != null && <div style={{ fontSize: 12.5, color: "rgba(242,239,231,.75)", marginBottom: 6 }}>Combined merit score: {combined}%</div>}
          <div style={{ fontSize: 12, color: "rgba(242,239,231,.7)" }}>Estimate from past-year data — not official</div>
        </div>
      )}
      {ranges && ranges.length === 0 && (
        <Card style={{ padding: 14, fontSize: 13.5, color: T.ink2 }}>That score is outside the range we can estimate. Try a value between 0 and {MAX[exam]}.</Card>
      )}
      {hasMarks && exam === "KCET" && !ranges && (
        <div style={{ fontSize: 13, color: T.red, marginTop: 4 }}>Add your 2nd PUC PCM % too — KCET rank can't be estimated from exam marks alone.</div>
      )}

      {note && ranges?.length > 0 && <div style={{ fontSize: 12.5, color: T.ink3, lineHeight: "19px", margin: "10px 2px" }}>{note}</div>}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", background: T.goldSoft, color: T.goldDark, borderRadius: 12, padding: "10px 12px", marginTop: 12, fontSize: 12.5, lineHeight: "18px" }}>
        <Info size={15} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>Rank at the same score changes a lot from year to year with paper difficulty and the number of students. Use this as a planning range, not a promised rank.</span>
      </div>
    </div>
  );
}
