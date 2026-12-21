import { useEffect, useState } from "react";
import { CalendarCheck, Loader2, Download } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, Field } from "../college/ui.jsx";
import { PAID_PLAN_IDS } from "../../lib/plans.js";
import { callAdmin } from "./api.js";
import { Pill, downloadText } from "./kit.jsx";

// Exam Season Pass (lib/seasonPass.js): one payment for a plan until the season end date.
// Settings here; the app's plans screen shows the pass while it's on sale (≈5 min CDN delay).

const IST = 5.5 * 3600000;
const toDateInput = (ms) => (ms ? new Date(ms + IST).toISOString().slice(0, 10) : "");
// The end date's last second, India time.
const fromDateInput = (s) => {
  if (!s) return 0;
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 23, 59, 59) - IST;
};
const SALE_TEXT = { off: "Switched off", ended: "Season over", closed: "Sales closed (too close to the end date)" };
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function SeasonPassPanel({ plans }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = (d) => {
    setData(d);
    setForm({ ...d.config, endDate: toDateInput(d.config.endsAt) });
  };
  useEffect(() => { callAdmin("season-get").then(load).catch((e) => setError(e.message)); }, []);

  if (!data || !form) return <div style={{ ...panel, marginBottom: 14 }}>{error ? <ErrorNote>{error}</ErrorNote> : <Loader2 size={16} className="spin" />}</div>;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const config = { ...form, price: Number(form.price), stopDays: Number(form.stopDays), endsAt: fromDateInput(form.endDate) };
  const plan = plans.find((p) => p.id === form.planId);
  const salesEnd = config.endsAt ? config.endsAt - config.stopDays * 86400000 : 0;

  async function run(kind, action, payload) {
    setBusy(kind); setError("");
    try { load(await callAdmin(action, payload)); } catch (e) { setError(e.message); } finally { setBusy(""); }
  }

  function exportCsv() {
    const head = ["Name", "Email", "Phone", "Paid on", "Amount", "Plan", "Until", "Active", "Payment id"];
    const rows = data.buyers.map((b) => [b.name, b.email, b.phone, fmtDate(b.paidAt, true), (b.amount || 0) / 100, b.planId, fmtDate(b.expiresAt, true), b.active ? "yes" : "no", b.paymentId].map(csvCell).join(","));
    downloadText("season-pass-buyers.csv", [head.join(","), ...rows].join("\n"));
  }

  return (
    <div style={{ ...panel, marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
        <CalendarCheck size={16} />
        <div style={{ fontSize: 14, fontWeight: 800, color: TEXT, flex: 1 }}>Exam Season Pass</div>
        {data.sale.onSale ? <Pill tone="green">On sale</Pill> : <Pill tone="grey">{SALE_TEXT[data.sale.reason] || "Not on sale"}</Pill>}
      </div>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 12 }}>
        One payment for a plan until the end date. No auto-renewal. Website only (hidden in the Android app). Every pass ends on the same date, whenever it was bought.
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        <Field label="Name on the card"><input value={form.title} onChange={set("title")} maxLength={40} style={input} /></Field>
        <Field label="Price (₹, one time)"><input type="number" min={1} value={form.price} onChange={set("price")} style={input} /></Field>
        <Field label="Gives the plan">
          <select value={form.planId} onChange={set("planId")} style={input}>
            {PAID_PLAN_IDS.map((id) => <option key={id} value={id}>{plans.find((p) => p.id === id)?.name || id}</option>)}
          </select>
        </Field>
        <Field label="Season ends on"><input type="date" value={form.endDate} onChange={set("endDate")} style={input} /></Field>
        <Field label="Stop selling (days before end)"><input type="number" min={0} max={365} value={form.stopDays} onChange={set("stopDays")} style={input} /></Field>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: TEXT, margin: "2px 0 10px" }}>
        <input type="checkbox" checked={form.enabled} onChange={set("enabled")} /> Sell the pass
      </label>
      {config.endsAt > 0 && (
        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10 }}>
          Students get {plan?.name || form.planId} until <b>{fmtDate(config.endsAt, true)}</b>. Sales stop automatically on <b>{fmtDate(salesEnd, true)}</b>.
          {plan && config.price ? <> Monthly {plan.name} is ₹{plan.price}, so the pass equals about {(config.price / plan.price).toFixed(1)} months.</> : null}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button onClick={() => run("save", "season-save", { config })} disabled={!!busy}>{busy === "save" && <Loader2 size={14} className="spin" />} Save pass settings</Button>
      </div>

      <div style={{ borderTop: `1px solid ${BORDER}`, marginTop: 14, paddingTop: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: TEXT, flex: 1 }}>
            Buyers: {data.totals.count} · active {data.totals.active} · ₹{data.totals.rupees.toLocaleString("en-IN")} collected
          </div>
          {data.buyers.length > 0 && <Button small variant="secondary" onClick={exportCsv}><Download size={13} /> CSV</Button>}
        </div>
        {data.buyers.length === 0 ? <div style={{ fontSize: 12.5, color: MUTED }}>No passes sold yet.</div> : data.buyers.slice(0, 50).map((b) => (
          <div key={b.uid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13, color: TEXT, opacity: b.active ? 1 : 0.55 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{b.name || "Student"} {!b.active && <Pill tone="red">switched off</Pill>}</div>
              <div style={{ fontSize: 11.5, color: MUTED }}>{[b.email, b.phone].filter(Boolean).join(" · ")} · paid ₹{(b.amount || 0) / 100} on {fmtDate(b.paidAt, true)} · until {fmtDate(b.expiresAt, true)}</div>
            </div>
            <Button small variant="secondary" disabled={!!busy} onClick={() => {
              if (b.active && !window.confirm(`Switch off ${b.name || "this student"}'s pass? Do this after refunding them in the Razorpay dashboard.`)) return;
              run(b.uid, "season-revoke", { uid: b.uid, active: !b.active });
            }}>{b.active ? "Switch off" : "Switch on"}</Button>
          </div>
        ))}
      </div>
    </div>
  );
}
