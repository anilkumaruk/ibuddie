import { useEffect, useState } from "react";
import { Loader2, Download, EyeOff, Eye, Gift, CheckCircle2 } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, panel, input, fmtDate } from "../college/theme.js";
import { Button, ErrorNote } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Pill, Empty, downloadText } from "./kit.jsx";

// Battle leaderboard: the monthly 1v1 table (win 3, draw 1, loss 0; Buddie-bot battles half).
// Pick a month, set the prize students see on the Battles page, record who got their prize,
// and hide cheats or test accounts from every leaderboard. Months follow India time.

function monthOptions(n = 12) {
  const out = [];
  const d = new Date(Date.now() + 5.5 * 3600 * 1000);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth() + 1;
  for (let i = 0; i < n; i++) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) { m = 12; y -= 1; }
  }
  return out;
}
const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const pts = (n) => (Number.isInteger(n) ? n : Number(n).toFixed(1));
const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function PrizeEditor({ month, prize, onSaved }) {
  const [text, setText] = useState(prize);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setText(prize), [prize, month]);
  async function save() {
    setBusy(true); setError("");
    try { await callAdmin("battle-prize-save", { month, prize: text }); onSaved(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <div style={{ ...panel, marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700, color: TEXT, marginBottom: 6 }}><Gift size={15} /> Prize for {monthName(month)}</div>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 8 }}>Students see this on the Battles page under “Top 3 this month win”. Leave empty to show no prize.</div>
      <ErrorNote>{error}</ErrorNote>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={300} placeholder={"1st: ₹500 Amazon voucher\n2nd: 1 month Pro free\n3rd: iBuddie T-shirt"} style={{ ...input, resize: "vertical" }} />
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
        <Button onClick={save} disabled={busy || text === prize}>{busy && <Loader2 size={14} className="spin" />} Save prize</Button>
      </div>
    </div>
  );
}

function WinnerCell({ month, row, entry, onSaved }) {
  const [busy, setBusy] = useState(false);
  const given = !!entry?.given;
  async function toggle() {
    setBusy(true);
    try { await callAdmin("battle-winner-save", { month, uid: row.uid, name: row.name, place: row.rank, given: !given, note: entry?.note || "" }); onSaved(); } finally { setBusy(false); }
  }
  if (!row.rank || row.rank > 3) return null;
  return given
    ? <button onClick={toggle} disabled={busy} title={`Given ${fmtDate(entry.givenAt)} by ${entry.by || "admin"} — click to undo`} style={{ border: "none", background: "none", cursor: "pointer", padding: 0 }}><Pill tone="green"><CheckCircle2 size={11} style={{ verticalAlign: -1 }} /> Prize given</Pill></button>
    : <Button small variant="secondary" onClick={toggle} disabled={busy}>Mark prize given</Button>;
}

export default function Battles() {
  const months = monthOptions();
  const [month, setMonth] = useState(months[0]);
  const { data, error, busy, reload } = useAdminData("battle-board", { month }, [month]);
  const [acting, setActing] = useState("");

  async function hide(row, on) {
    if (on && !window.confirm(`Hide ${row.name} from every battle leaderboard? Their battles still count; they just won't be listed or win prizes.`)) return;
    setActing(row.uid);
    try { await callAdmin("battle-hide", { uid: row.uid, name: row.name, hide: on }); await reload(); } finally { setActing(""); }
  }

  function exportCsv() {
    const head = ["Rank", "Name", "Email", "Phone", "Points", "Wins", "Draws", "Losses", "Battles", "Hidden", "Prize given"];
    const lines = data.rows.map((r) => [r.rank || "", r.name, r.email, r.phone, r.points, r.wins, r.draws, r.losses, r.battles, r.hidden ? "yes" : "", data.winners[r.uid]?.given ? "yes" : ""].map(csvCell).join(","));
    downloadText(`battle-leaderboard-${month}.csv`, [head.join(","), ...lines].join("\n"));
  }

  return (
    <div>
      <PageHeader title="Battle leaderboard" subtitle="Monthly 1v1 table — win 3, draw 1, loss 0; battles against Buddie bot count half." busy={busy} onRefresh={() => reload()}>
        <select value={month} onChange={(e) => setMonth(e.target.value)} style={{ ...input, width: "auto" }}>
          {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
        {data?.rows?.length > 0 && <Button small variant="secondary" onClick={exportCsv}><Download size={13} /> CSV</Button>}
      </PageHeader>
      {!data ? <Loading error={error} /> : (
        <>
          <ErrorNote>{error}</ErrorNote>
          <PrizeEditor month={month} prize={data.prize} onSaved={() => reload()} />
          <div style={panel}>
            {data.rows.length === 0 ? <Empty>No 1v1 battles finished in {monthName(month)}.</Empty> : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, color: TEXT }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: MUTED, fontSize: 11.5 }}>
                      {["#", "Student", "Contact", "Points", "W / D / L", "Battles", "Prize", ""].map((h) => <th key={h} style={{ padding: "6px 8px", borderBottom: `1px solid ${BORDER}`, fontWeight: 700 }}>{h}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.uid} style={{ opacity: r.hidden ? 0.5 : 1, background: r.rank && r.rank <= 3 ? PAPER : "transparent" }}>
                        <td style={{ padding: "8px", fontWeight: 800 }}>{r.hidden ? "—" : r.rank}</td>
                        <td style={{ padding: "8px", fontWeight: 600 }}>{r.name}{r.hidden && <> <Pill tone="red">hidden</Pill></>}</td>
                        <td style={{ padding: "8px", color: MUTED, fontSize: 12 }}>{[r.email, r.phone].filter(Boolean).join(" · ") || "—"}</td>
                        <td style={{ padding: "8px", fontWeight: 700 }}>{pts(r.points)}</td>
                        <td style={{ padding: "8px" }}>{r.wins} / {r.draws} / {r.losses}</td>
                        <td style={{ padding: "8px" }}>{r.battles}</td>
                        <td style={{ padding: "8px" }}>{!r.hidden && <WinnerCell month={month} row={r} entry={data.winners[r.uid]} onSaved={() => reload()} />}</td>
                        <td style={{ padding: "8px", textAlign: "right" }}>
                          <Button small variant="secondary" disabled={acting === r.uid} onClick={() => hide(r, !r.hidden)}>
                            {r.hidden ? <><Eye size={12} /> Show</> : <><EyeOff size={12} /> Hide</>}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {data.hiddenList.length > 0 && (
            <div style={{ ...panel, marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: TEXT, marginBottom: 8 }}>Hidden from all leaderboards ({data.hiddenList.length})</div>
              {data.hiddenList.map((h) => (
                <div key={h.uid} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
                  <span style={{ flex: 1 }}>{h.name || h.uid} <span style={{ color: MUTED, fontSize: 11.5 }}>· hidden {fmtDate(h.at)} by {h.by}</span></span>
                  <Button small variant="secondary" disabled={acting === h.uid} onClick={() => hide(h, false)}><Eye size={12} /> Show again</Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
