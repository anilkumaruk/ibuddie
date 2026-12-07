import { useState } from "react";
import { XCircle } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, BAR, panel, sectionTitle, fmtDate } from "../college/theme.js";
import { Button, StatTile } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { PLAN_LABELS } from "../../lib/plans.js";
import { useAdminData, PageHeader, Loading, Tabs, Pill, Empty, inr, num } from "./kit.jsx";

// Payments: straight from Razorpay (subscriptions + the last ~6 months of payments), so it's
// always the real money, not our copy of it. Nothing here is stored in Firestore.

const STATUS_TONE = { active: "green", authenticated: "grey", created: "grey", pending: "gold", halted: "red", cancelled: "grey", completed: "grey", expired: "grey" };
const TIER = PLAN_LABELS;

function IncomeChart({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.net));
  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 150 }}>
        {rows.map((r) => (
          <div key={r.month} title={`${r.month}: ${inr(r.net)} net (${r.payments} payments, ${inr(r.refunded)} refunded)`} style={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
            <span style={{ fontSize: 11, color: MUTED, marginBottom: 3, fontVariantNumeric: "tabular-nums" }}>{r.net ? inr(r.net) : ""}</span>
            <div style={{ width: "100%", maxWidth: 46, height: `${(r.net / max) * 85}%`, minHeight: r.net ? 4 : 2, background: r.net ? BAR : PAPER, borderRadius: "4px 4px 0 0" }} />
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, borderTop: `1px solid ${BORDER}`, paddingTop: 6, marginTop: 6 }}>
        {rows.map((r) => <span key={r.month} style={{ flex: 1, textAlign: "center", fontSize: 11, color: MUTED }}>{new Date(`${r.month}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short" })}</span>)}
      </div>
    </div>
  );
}

export default function Payments({ isMobile }) {
  const { data, error, busy, reload } = useAdminData("payments");
  const [tab, setTab] = useState("active");
  if (!data) return <div><PageHeader title="Payments" /><Loading error={error} /></div>;
  const thisMonth = data.income.at(-1);
  const lastMonth = data.income.at(-2);
  const shown = data.rows.filter((r) => (tab === "active" ? r.status === "active" : tab === "ended" ? ["cancelled", "completed", "halted", "expired"].includes(r.status) : true));

  async function cancel(r) {
    if (!window.confirm(`Stop auto-renewal for ${r.student || r.id}? They keep Pro until ${fmtDate(r.currentEnd, true) || "the end of this cycle"}, then it ends. Razorpay can't undo this.`)) return;
    try {
      await callAdmin("payment-cancel", { subscriptionId: r.id });
      reload();
    } catch (e) {
      alert(e.message);
    }
  }

  return (
    <div>
      <PageHeader title="Payments" subtitle="Live from Razorpay: subscriptions, renewals, cancellations and income." busy={busy} onRefresh={reload} />
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
        <StatTile label="Income this month" value={inr(thisMonth?.net)} hint={`${num(thisMonth?.payments)} payments${thisMonth?.refunded ? ` · ${inr(thisMonth.refunded)} refunded` : ""}`} />
        <StatTile label="Last month" value={inr(lastMonth?.net)} hint={`${num(lastMonth?.payments)} payments`} />
        <StatTile label="Active subscriptions" value={num(data.counts.active)} hint={Object.entries(data.activeByTier).map(([k, v]) => `${v} ${TIER[k] || k}`).join(" · ") || "none"} />
        <StatTile label="Renewals" value={num(data.renewals)} hint={`${num(data.counts.cancelled + data.counts.completed)} cancelled · ${num(data.counts.halted)} failed`} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "3fr 2fr", gap: 16, marginBottom: 16 }}>
        <div style={panel}>
          <div style={sectionTitle}>Monthly income (after refunds)</div>
          <IncomeChart rows={data.income} />
          {thisMonth?.failed > 0 && <div style={{ fontSize: 12, color: MUTED, marginTop: 8 }}>{thisMonth.failed} failed payment attempt{thisMonth.failed === 1 ? "" : "s"} this month (Razorpay retries renewals before giving up).</div>}
        </div>
        <div style={panel}>
          <div style={sectionTitle}>Recent payments</div>
          {data.recentPayments.length ? data.recentPayments.slice(0, 8).map((p) => (
            <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "7px 0", borderTop: `1px solid ${BORDER}`, fontSize: 12.5 }}>
              <span style={{ color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.email || p.id}<div style={{ fontSize: 11, color: MUTED }}>{fmtDate(p.createdAt, true)} · {p.method || "–"}</div></span>
              <span style={{ textAlign: "right" }}>{inr(p.amount)}<div><Pill tone={p.status === "captured" ? "green" : p.status === "failed" ? "red" : "grey"}>{p.status}</Pill></div></span>
            </div>
          )) : <Empty>No payments yet.</Empty>}
        </div>
      </div>
      <div style={panel}>
        <Tabs value={tab} onChange={setTab} tabs={[
          { key: "active", label: "Active", count: data.counts.active },
          { key: "ended", label: "Cancelled / failed" },
          { key: "all", label: "All" },
        ]} />
        {shown.map((r) => (
          <div key={r.id} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr auto" : "minmax(0,1.6fr) 100px 90px 130px 100px 80px", gap: 10, padding: "10px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, alignItems: "center" }}>
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: TEXT, fontWeight: 600 }}>
              {r.student || <span style={{ color: MUTED, fontWeight: 400 }}>Unknown student</span>}
              <div style={{ fontSize: 11, color: MUTED, fontWeight: 400, fontFamily: "ui-monospace, Menlo, monospace" }}>{r.id}</div>
            </span>
            {!isMobile && <span>{TIER[r.tier] || r.tier}</span>}
            {!isMobile && <span style={{ color: MUTED }}>{r.paidCount} paid</span>}
            {!isMobile && <span style={{ color: MUTED }}>{r.status === "active" ? `renews ${fmtDate(r.currentEnd, true) || "–"}` : r.endedAt ? `ended ${fmtDate(r.endedAt, true)}` : `since ${fmtDate(r.createdAt, true)}`}</span>}
            <span><Pill tone={STATUS_TONE[r.status] || "grey"}>{r.status}</Pill></span>
            {!isMobile && <span style={{ textAlign: "right" }}>{r.status === "active" && <Button small variant="ghost" onClick={() => cancel(r)} title="Stop auto-renewal"><XCircle size={13} /> Stop</Button>}</span>}
          </div>
        ))}
        {!shown.length && <Empty>No subscriptions here.</Empty>}
        {data.truncated && <div style={{ fontSize: 12, color: MUTED, marginTop: 10 }}>Showing the newest 2,000 payments — open the Razorpay dashboard for older ones.</div>}
      </div>
    </div>
  );
}
