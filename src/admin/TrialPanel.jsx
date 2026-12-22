import { useEffect, useState } from "react";
import { Gift, Loader2, Download } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, Field } from "../college/ui.jsx";
import { PAID_PLAN_IDS } from "../../lib/plans.js";
import { callAdmin } from "./api.js";
import { Pill, downloadText } from "./kit.jsx";

// Free trial (lib/trial.js): new students get a paid plan for a few days, started on their
// first login. Once per account, email/phone and device. Settings here.

const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function TrialPanel({ plans }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = (d) => { setData(d); setForm(d.config); };
  useEffect(() => { callAdmin("trial-get").then(load).catch((e) => setError(e.message)); }, []);

  if (!data || !form) return <div style={{ ...panel, marginBottom: 14 }}>{error ? <ErrorNote>{error}</ErrorNote> : <Loader2 size={16} className="spin" />}</div>;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const config = { ...form, days: Number(form.days), costCap: Number(form.costCap) };
  const plan = plans.find((p) => p.id === form.planId);
  const now = Date.now();

  async function run(kind, action, payload) {
    setBusy(kind); setError("");
    try { load(await callAdmin(action, payload)); } catch (e) { setError(e.message); } finally { setBusy(""); }
  }

  function exportCsv() {
    const head = ["Name", "Email", "Phone", "Plan", "Started", "Ends", "Active"];
    const rows = data.trials.map((t) => [t.name, t.email, t.phone, t.planId, fmtDate(t.startedAt, true), fmtDate(t.expiresAt, true), t.active ? "yes" : "no"].map(csvCell).join(","));
    downloadText("free-trials.csv", [head.join(","), ...rows].join("\n"));
  }

  return (
    <div style={{ ...panel, marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}>
        <Gift size={16} />
        <div style={{ fontSize: 14, fontWeight: 800, color: TEXT, flex: 1 }}>Free trial</div>
        {data.config.enabled ? <Pill tone="green">On</Pill> : <Pill tone="grey">Switched off</Pill>}
      </div>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 12 }}>
        New students get this plan free from their first login, on the website and in the Android app. Each email (or phone number for phone logins) and each device gets it only once. Students who signed up before it was switched on don't get it. Switching it off stops new trials; trials already running carry on (end one early below).
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        <Field label="Gives the plan">
          <select value={form.planId} onChange={set("planId")} style={input}>
            {PAID_PLAN_IDS.map((id) => <option key={id} value={id}>{plans.find((p) => p.id === id)?.name || id}</option>)}
          </select>
        </Field>
        <Field label="Length (days)"><input type="number" min={1} max={31} value={form.days} onChange={set("days")} style={input} /></Field>
        <Field label="AI budget during trial (₹, 0 = plan's)"><input type="number" min={0} max={5000} value={form.costCap} onChange={set("costCap")} style={input} /></Field>
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, color: TEXT, margin: "2px 0 10px" }}>
        <input type="checkbox" checked={form.enabled} onChange={set("enabled")} /> Give new students the free trial
      </label>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10 }}>
        New students get <b>{plan?.name || form.planId}</b> free for <b>{config.days} days</b> from their first login.
        {config.costCap > 0 ? <> Once their AI costs ₹{config.costCap} that month, Mind doubts are answered by Spark and diagrams pause, as with the plan's own cap.</> : <> The plan's own monthly AI cap applies.</>}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button onClick={() => run("save", "trial-save", { config })} disabled={!!busy}>{busy === "save" && <Loader2 size={14} className="spin" />} Save trial settings</Button>
      </div>

      <div style={{ borderTop: `1px solid ${BORDER}`, marginTop: 14, paddingTop: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: TEXT, flex: 1 }}>Trials started: {data.totals.count} · on trial now {data.totals.live}</div>
          {data.trials.length > 0 && <Button small variant="secondary" onClick={exportCsv}><Download size={13} /> CSV</Button>}
        </div>
        {data.trials.length === 0 ? <div style={{ fontSize: 12.5, color: MUTED }}>No trials yet.</div> : data.trials.slice(0, 50).map((t) => {
          const live = t.active && t.expiresAt > now;
          return (
            <div key={t.uid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13, color: TEXT, opacity: live ? 1 : 0.55 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{t.name || "Student"} {!t.active ? <Pill tone="red">ended early</Pill> : !live && <Pill tone="grey">finished</Pill>}</div>
                <div style={{ fontSize: 11.5, color: MUTED }}>{[t.email, t.phone].filter(Boolean).join(" · ")} · {t.planId} · {fmtDate(t.startedAt, true)} → {fmtDate(t.expiresAt, true)}</div>
              </div>
              {t.expiresAt > now && (
                <Button small variant="secondary" disabled={!!busy} onClick={() => run(t.uid, "trial-revoke", { uid: t.uid, active: !t.active })}>{t.active ? "End trial" : "Turn back on"}</Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
