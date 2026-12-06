import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, BAR, panel, input, sectionTitle, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, StatTile } from "../college/ui.jsx";
import { USD_TO_INR } from "../../lib/adminOps.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Alert, usd, inr, num } from "./kit.jsx";

// AI costs: questions answered per day and what they cost, from the token counts /api/ask
// reports after each answer (usageDaily/{date}). Costs are estimates at the prices below —
// check the Anthropic and Google consoles for the real bill. Other AI features (mock tests,
// PYQ explanations, study plans, voice) aren't counted yet; AI Lecture scripts made from the
// admin panel are.

function DayChart({ days, metric }) {
  const max = Math.max(metric === "usd" ? 0.01 : 1, ...days.map((d) => d[metric]));
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 140 }}>
        {days.map((d) => (
          <div key={d.date} title={`${d.date}: ${num(d.questions)} questions · ${usd(d.usd)}`} style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end" }}>
            <div style={{ width: "100%", height: `${(d[metric] / max) * 100}%`, minHeight: d[metric] ? 3 : 1, background: d[metric] ? BAR : PAPER, borderRadius: "3px 3px 0 0" }} />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: MUTED, marginTop: 6, borderTop: `1px solid ${BORDER}`, paddingTop: 6 }}>
        <span>{fmtDate(Date.parse(days[0]?.date))}</span><span>Today</span>
      </div>
    </div>
  );
}

function Settings({ prices, alerts, onSaved }) {
  const [p, setP] = useState(prices);
  const [a, setA] = useState(alerts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await callAdmin("ai-settings", { prices: p, alerts: a });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const numInput = (value, onChange) => <input type="number" min="0" step="0.01" value={value} onChange={(e) => onChange(e.target.value)} style={{ ...input, width: 90, padding: "7px 9px" }} />;
  return (
    <div style={panel}>
      <div style={sectionTitle}>Alerts & prices</div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 14, fontSize: 13, color: TEXT, alignItems: "center" }}>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>Warn when today passes $ {numInput(a.dailyUsd, (v) => setA({ ...a, dailyUsd: v }))}</label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>or this month passes $ {numInput(a.monthlyUsd, (v) => setA({ ...a, monthlyUsd: v }))}</label>
      </div>
      <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>Alerts show on the Overview, in the sidebar and here. Set 0 to turn one off. Prices are US$ per million tokens.</div>
      {Object.entries(p).map(([k, v]) => (
        <div key={k} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13, flexWrap: "wrap" }}>
          <span style={{ flex: 1, minWidth: 160, color: TEXT }}>{v.label}</span>
          <span style={{ color: MUTED, fontSize: 12 }}>in</span>{numInput(v.in, (x) => setP({ ...p, [k]: { ...v, in: x } }))}
          <span style={{ color: MUTED, fontSize: 12 }}>out</span>{numInput(v.out, (x) => setP({ ...p, [k]: { ...v, out: x } }))}
        </div>
      ))}
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10, marginTop: 12 }}>
        {saved && <span style={{ fontSize: 12.5, color: MUTED }}>Saved.</span>}
        <Button onClick={save} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Save</Button>
      </div>
    </div>
  );
}

export default function AiCosts({ isMobile, onBadgeChange }) {
  const [days, setDays] = useState(30);
  const { data, error, busy, reload } = useAdminData("ai-usage", { days }, [days]);
  const [metric, setMetric] = useState("questions");
  if (!data) return <div><PageHeader title="AI costs" /><Loading error={error} /></div>;
  const totals = data.days.reduce((acc, d) => {
    for (const [k, m] of Object.entries(d.byModel)) {
      acc[k] = acc[k] || { q: 0, in: 0, out: 0, usd: 0 };
      acc[k].q += m.q; acc[k].in += m.in; acc[k].out += m.out; acc[k].usd += m.usd;
    }
    return acc;
  }, {});
  const rangeUsd = data.days.reduce((s, d) => s + d.usd, 0);
  const rangeQ = data.days.reduce((s, d) => s + d.questions, 0);

  return (
    <div>
      <PageHeader title="AI costs" subtitle="Estimated from token counts at the prices below. Your Anthropic / Google bill is the real number." busy={busy} onRefresh={reload}>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...input, width: "auto" }}>
          {[7, 30, 60, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}
        </select>
      </PageHeader>
      {data.alerts.map((a) => (
        <Alert key={a.kind}>
          <b>{a.kind === "daily" ? "Today's" : "This month's"} AI spend is {usd(a.usd)}</b> — over your {usd(a.limit)} alert. Check for unusual traffic (one account asking hundreds of questions), or raise the limit below.
        </Alert>
      ))}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        <StatTile label="Questions today" value={num(data.today.questions)} hint={`${usd(data.today.usd)} · ${inr(data.today.usd * USD_TO_INR)}`} />
        <StatTile label="This month" value={usd(data.month.usd)} hint={`${num(data.month.questions)} questions · ${inr(data.month.usd * USD_TO_INR)}`} />
        <StatTile label={`Last ${days} days`} value={usd(rangeUsd)} hint={`${num(rangeQ)} questions`} />
        <StatTile label="Per question" value={rangeQ ? `$${(rangeUsd / rangeQ).toFixed(4)}` : "–"} hint="average" />
      </div>
      <div style={{ ...panel, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ ...sectionTitle, marginBottom: 0 }}>Per day</div>
          <div style={{ display: "flex", gap: 4 }}>
            {[["questions", "Questions"], ["usd", "Spend"]].map(([k, l]) => <Button key={k} small variant={metric === k ? "primary" : "secondary"} onClick={() => setMetric(k)}>{l}</Button>)}
          </div>
        </div>
        <DayChart days={data.days} metric={metric} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16 }}>
        <div style={panel}>
          <div style={sectionTitle}>By model · last {days} days</div>
          {Object.entries(totals).filter(([, m]) => m.q).sort((a, b) => b[1].usd - a[1].usd).map(([k, m]) => (
            <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
              <span style={{ color: TEXT }}>{data.prices[k]?.label || k}<div style={{ fontSize: 11.5, color: MUTED }}>{num(m.q)} {k === "lecture" ? "scripts" : "questions"} · {num(Math.round((m.in + m.out) / 1000))}k tokens</div></span>
              <span style={{ fontWeight: 700, color: TEXT }}>{usd(m.usd)}</span>
            </div>
          ))}
          {!Object.values(totals).some((m) => m.q) && <div style={{ fontSize: 13, color: MUTED, padding: 12 }}>No questions logged yet. Counting starts once this version is deployed.</div>}
        </div>
        <Settings prices={data.prices} alerts={data.alertConfig} key={JSON.stringify([data.prices, data.alertConfig])} onSaved={() => { reload(); onBadgeChange?.(); }} />
      </div>
    </div>
  );
}
