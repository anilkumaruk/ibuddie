import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, BAR, panel, input, sectionTitle, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, StatTile } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Alert, Pill, inr, num } from "./kit.jsx";

// AI costs (AI_COST_PLAN_SPEC.md §7): every model call the app makes — doubts, Viva, mock
// tests, study plans, PYQs, topics — is logged with its tokens, and its ₹ cost is computed on
// the server from lib/ai/prices.js. Costs are all-in (card forex + 18% GST, at the page's
// ₹/$ rate). The 65% line: AI cost should stay under 65% of what a plan brings in.
// Staff-only page, so real model names are fine here (spec §1A rule 7).

const inr2 = (x) => (x == null ? "–" : `₹${Number(x).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const TARGET_SHARE = 0.65;

const FEATURE_LABELS = {
  fastDoubt: "Spark doubts", deepDoubt: "Mind doubts", kanglish: "Kanglish doubts", vivaGrade: "Voice Viva",
  mockTest: "Mock tests", studyPlan: "Study plans", pyq: "PYQ practice", importantTopics: "Important topics",
  lecture: "Custom lectures", assistant: "Genius assistant", lite: "iBuddie Lite (self-hosted)",
};

function DayChart({ days, metric }) {
  const max = Math.max(metric === "inr" ? 1 : 1, ...days.map((d) => d[metric]));
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 3, height: 140 }}>
        {days.map((d) => (
          <div key={d.date} title={`${d.date}: ${num(d.calls)} calls · ${inr2(d.inr)}`} style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end" }}>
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

function Breakdown({ title, rows, empty }) {
  return (
    <div style={panel}>
      <div style={sectionTitle}>{title}</div>
      {rows.map((r) => (
        <div key={r.key} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
          <span style={{ color: TEXT, minWidth: 0 }}>{r.label}<div style={{ fontSize: 11.5, color: MUTED }}>{r.note}</div></span>
          <span style={{ fontWeight: 700, color: TEXT, whiteSpace: "nowrap" }}>{inr2(r.inr)}</span>
        </div>
      ))}
      {!rows.length && <div style={{ fontSize: 13, color: MUTED, padding: 12 }}>{empty}</div>}
    </div>
  );
}

const th = { textAlign: "left", fontSize: 11.5, color: MUTED, fontWeight: 600, padding: "6px 8px", borderBottom: `1px solid ${BORDER}`, whiteSpace: "nowrap" };
const td = { fontSize: 13, color: TEXT, padding: "8px", borderBottom: `1px solid ${BORDER}`, whiteSpace: "nowrap" };

function PlanTable({ rows }) {
  return (
    <div style={{ ...panel, marginBottom: 16 }}>
      <div style={sectionTitle}>This month by plan · AI cost vs revenue</div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>Plan</th><th style={th}>Subscribers</th><th style={th}>Revenue / month</th><th style={th}>AI cost</th>
              <th style={th}>Cost ÷ revenue</th><th style={th}>Active students</th><th style={th}>Cost per student</th><th style={th}>Budget</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const hot = r.costShare != null && r.costShare > TARGET_SHARE;
              const perHot = r.perStudent != null && r.budget != null && r.perStudent > r.budget;
              return (
                <tr key={r.plan}>
                  <td style={{ ...td, fontWeight: 600 }}>{r.name}</td>
                  <td style={td}>{r.subscribers == null ? "–" : num(r.subscribers)}</td>
                  <td style={td}>{r.revenue == null ? "–" : inr(r.revenue)}</td>
                  <td style={td}>{inr2(r.cost)}<div style={{ fontSize: 11, color: MUTED }}>{num(r.calls)} calls</div></td>
                  <td style={td}>{r.costShare == null ? "–" : <Pill tone={hot ? "red" : "green"}>{pct(r.costShare)}</Pill>}</td>
                  <td style={td}>{num(r.students)}</td>
                  <td style={td}>{perHot ? <Pill tone="red">{inr2(r.perStudent)}</Pill> : inr2(r.perStudent)}</td>
                  <td style={td}>{r.budget == null ? "–" : inr(r.budget)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 12, color: MUTED, marginTop: 10, lineHeight: 1.5 }}>
        Revenue = active subscribers × today's price (an estimate; older Haiku Pro / Sonnet Pro subscribers count as Starter / Pro). Keep cost ÷ revenue under {pct(TARGET_SHARE)}.
        Budget is the most one student on the plan should cost a month.
      </div>
    </div>
  );
}

function Students({ title, rows, budgets, empty }) {
  return (
    <div style={panel}>
      <div style={sectionTitle}>{title}</div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={th}>Student</th><th style={th}>Plan</th><th style={th}>Calls</th><th style={th}>This month</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.uid}>
                <td style={{ ...td, maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }} title={s.uid}>{s.name || s.uid.slice(0, 10)}</td>
                <td style={td}>{s.plan}</td>
                <td style={td}>{num(s.calls)}</td>
                <td style={td}>
                  {s.over ? <Pill tone="red" title={`Over the ${inr(budgets[s.plan])} budget`}>{inr2(s.inr)}</Pill> : inr2(s.inr)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && <div style={{ fontSize: 13, color: MUTED, padding: 12 }}>{empty}</div>}
    </div>
  );
}

function AlertSettings({ alerts, onSaved }) {
  const [a, setA] = useState(alerts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await callAdmin("ai-settings", { alerts: a });
      setSaved(true);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const numInput = (value, onChange) => <input type="number" min="0" step="1" value={value} onChange={(e) => onChange(e.target.value)} style={{ ...input, width: 100, padding: "7px 9px" }} />;
  return (
    <div style={panel}>
      <div style={sectionTitle}>Spend alerts</div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 10, fontSize: 13, color: TEXT, alignItems: "center" }}>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>Warn when today passes ₹ {numInput(a.dailyInr, (v) => setA({ ...a, dailyInr: v }))}</label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>or this month passes ₹ {numInput(a.monthlyInr, (v) => setA({ ...a, monthlyInr: v }))}</label>
      </div>
      <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>Alerts show on the Overview, in the sidebar and here. Set 0 to turn one off. Model prices live in the code (lib/ai/prices.js).</div>
      <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 10 }}>
        {saved && <span style={{ fontSize: 12.5, color: MUTED }}>Saved.</span>}
        <Button onClick={save} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />} Save</Button>
      </div>
    </div>
  );
}

export default function AiCosts({ isMobile, onBadgeChange }) {
  const [days, setDays] = useState(30);
  const { data, error, busy, reload } = useAdminData("ai-usage", { days }, [days]);
  const [metric, setMetric] = useState("inr");
  if (!data) return <div><PageHeader title="AI costs" /><Loading error={error} /></div>;
  const m = data.month;
  const featureRows = Object.entries(m.byFeature || {})
    .map(([k, v]) => ({ key: k, label: FEATURE_LABELS[k] || k, inr: v.inr || 0, note: `${num(v.calls)} calls · ${inr2(v.calls ? v.inr / v.calls : 0)} each` }))
    .sort((a, b) => b.inr - a.inr);
  const modelRows = Object.entries(m.byModel || {})
    .map(([k, v]) => ({ key: k, label: k, inr: v.inr || 0, note: `${num(v.calls)} calls · ${num(Math.round(((v.in || 0) + (v.cacheRead || 0) + (v.cacheWrite || 0)) / 1000))}k in · ${num(Math.round((v.out || 0) / 1000))}k out` }))
    .sort((a, b) => b.inr - a.inr);

  return (
    <div>
      <PageHeader title="AI costs" subtitle={`Every AI call, priced on the server at ₹${data.fxInr}/$ all-in (forex + GST). Check against the Anthropic and Google consoles.`} busy={busy} onRefresh={reload}>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...input, width: "auto" }}>
          {[7, 30, 60, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}
        </select>
      </PageHeader>
      {data.alerts.map((a) => (
        <Alert key={a.kind}>
          <b>{a.kind === "daily" ? "Today's" : "This month's"} AI spend is {inr(a.inr)}</b> — over your {inr(a.limit)} alert. Check the top students below for unusual traffic, or raise the limit.
        </Alert>
      ))}
      {data.overBudget.length > 0 && (
        <Alert tone="gold">
          <b>{data.overBudget.length} student{data.overBudget.length === 1 ? " is" : "s are"} over their plan's monthly AI budget.</b> They aren't blocked — their plan limits still cap them — but worth a look.
        </Alert>
      )}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        <StatTile label="Today" value={inr2(data.today.inr)} hint={`${num(data.today.calls)} AI calls`} />
        <StatTile label="This month" value={inr(m.inr)} hint={`${num(m.calls)} AI calls`} />
        <StatTile label="Per active student" value={inr2(data.perStudent)} hint={`${num(data.studentCount)} students used AI this month`} />
        <StatTile label="Cache hit rate" value={pct(m.cacheHitRate)} hint="share of prompt tokens read from cache" />
      </div>
      <PlanTable rows={data.byPlan} />
      <div style={{ ...panel, marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ ...sectionTitle, marginBottom: 0 }}>Per day · last {days} days</div>
          <div style={{ display: "flex", gap: 4 }}>
            {[["inr", "Spend"], ["calls", "Calls"]].map(([k, l]) => <Button key={k} small variant={metric === k ? "primary" : "secondary"} onClick={() => setMetric(k)}>{l}</Button>)}
          </div>
        </div>
        <DayChart days={data.days} metric={metric} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <Breakdown title="This month by feature" rows={featureRows} empty="No AI calls logged yet. Logging starts once this version is deployed." />
        <Breakdown title="This month by model" rows={modelRows} empty="No AI calls logged yet." />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <Students title="Top 20 students by AI cost this month" rows={data.top} budgets={data.budgets} empty="No students yet this month." />
        <Students title="Over their plan's budget" rows={data.overBudget} budgets={data.budgets} empty="Nobody is over budget." />
      </div>
      <AlertSettings alerts={data.alertConfig} key={JSON.stringify(data.alertConfig)} onSaved={() => { reload(); onBadgeChange?.(); }} />
    </div>
  );
}
