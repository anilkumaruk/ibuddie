import { useState, useEffect, useCallback } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { TEXT, MUTED, BORDER, INK, PAPER, panel, input } from "../college/theme.js";
import { Button, ErrorNote } from "../college/ui.jsx";
import { callAdmin } from "./api.js";

// Signup funnel: of the students who signed up in a window, how many came back, used AI,
// took a test, started the trial and paid. Each step is a share of sign-ups.

const WINDOWS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 0, label: "All time" },
];

export default function Funnel() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setData(null);
    setError("");
    callAdmin("funnel", { days }).then(setData).catch((e) => setError(e.message));
  }, [days]);
  useEffect(() => { load(); }, [load]);

  const steps = data?.steps || [];
  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>Signup funnel</div>
        <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>Students who signed up in the period, and how many went on to each step. Guests aren't counted.</div>
      </div>
      <div style={panel}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 14 }}>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...input, width: "auto", padding: "6px 8px" }}>
            {WINDOWS.map((w) => <option key={w.days} value={w.days}>{w.label}</option>)}
          </select>
          <Button small variant="secondary" onClick={load}><RefreshCw size={13} /> Refresh</Button>
        </div>
        <ErrorNote>{error}</ErrorNote>
        {!data && !error && <div style={{ padding: 20, textAlign: "center" }}><Loader2 size={18} color={MUTED} className="spin" /></div>}
        {data && steps[0]?.count === 0 && <div style={{ fontSize: 13, color: MUTED }}>No sign-ups in this period.</div>}
        {data && steps[0]?.count > 0 && (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: MUTED, fontSize: 11.5, textAlign: "left" }}>
                <th style={{ padding: "6px 0", fontWeight: 700 }}>Step</th>
                <th style={{ padding: "6px 8px", fontWeight: 700, textAlign: "right" }}>Students</th>
                <th style={{ padding: "6px 0", fontWeight: 700, width: "45%" }}>Share of sign-ups</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((s, i) => {
                const prev = steps[i - 1];
                const drop = prev && prev.count > s.count && i > 0 ? prev.count - s.count : 0;
                return (
                  <tr key={s.key} style={{ borderTop: `1px solid ${BORDER}` }}>
                    <td style={{ padding: "10px 0", color: TEXT }}>{s.label}</td>
                    <td style={{ padding: "10px 8px", color: TEXT, fontWeight: 700, textAlign: "right" }}>{s.count.toLocaleString("en-IN")}</td>
                    <td style={{ padding: "10px 0" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{ flex: 1, height: 10, background: PAPER, borderRadius: 4, overflow: "hidden" }}>
                          <div style={{ width: `${s.pct}%`, height: "100%", background: INK, borderRadius: 4 }} />
                        </div>
                        <span style={{ width: 40, textAlign: "right", color: TEXT }}>{s.pct}%</span>
                      </div>
                      {drop > 0 && <div style={{ fontSize: 11.5, color: MUTED, marginTop: 2 }}>{drop.toLocaleString("en-IN")} fewer than the step above</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {data && <div style={{ fontSize: 12, color: MUTED, marginTop: 12 }}>A student counts for a step if they did it at least once. Steps can happen in any order, e.g. someone can pay without taking a test. "Paid" means a Razorpay monthly plan or a Season Pass; free days given by the team and college seats don't count.</div>}
      </div>
    </div>
  );
}
