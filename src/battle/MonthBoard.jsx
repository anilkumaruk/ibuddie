import { useEffect, useState } from "react";
import { Trophy, Gift, Crown } from "lucide-react";
import { T } from "../theme.js";
import { Card } from "../ui/kit.jsx";
import { callBattle } from "./battleApi.js";

// This month's battle leaderboard on the Battles page (api/_routes/battle.js → board).
// 1v1 results only: win 3, draw 1, loss 0; battles against Buddie bot count half.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: T.ink3 };
const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const pts = (n) => (Number.isInteger(n) ? n : n.toFixed(1));
const MEDAL = ["#E3B23C", "#AEB4BB", "#C98A55"];

export default function MonthBoard() {
  const [data, setData] = useState(null);
  const [all, setAll] = useState(false);
  useEffect(() => { callBattle("board").then(setData).catch(() => setData({ error: true })); }, []);
  if (!data || data.error) return null;

  const rows = all ? data.top : data.top.slice(0, 10);
  return (
    <Card style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Trophy size={18} color={T.gold} />
        <div style={{ flex: 1, fontWeight: 700, fontSize: 15, color: T.ink }}>{monthName(data.month)} leaderboard</div>
      </div>
      {data.prize && (
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: `linear-gradient(135deg, ${T.brand.maroon}, ${T.brand.maroonDeep})`, color: T.brand.cream, borderRadius: 12, padding: "10px 12px", fontSize: 13, lineHeight: "18px" }}>
          <Gift size={18} color={T.brand.gold} style={{ flex: "none", marginTop: 1 }} />
          <div><b style={{ color: T.brand.gold }}>Top 3 this month win</b><div style={{ whiteSpace: "pre-line" }}>{data.prize}</div></div>
        </div>
      )}
      <div style={{ fontSize: 12, color: T.ink3 }}>Win 3 points, draw 1. Battles with Buddie bot count half. Resets on the 1st.</div>

      {data.top.length === 0 ? (
        <div style={{ fontSize: 13, color: T.ink2, padding: "8px 0" }}>No battles yet this month — win one to take the top spot!</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {rows.map((r, k) => (
            <div key={r.rank} className="ib-row-in" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 6px", borderTop: k ? `1px solid ${T.rule}` : "none", background: r.me ? T.goldSoft : "transparent", borderRadius: r.me ? 8 : 0, animationDelay: `${Math.min(k, 10) * 40}ms` }}>
              <span style={{ width: 26, height: 26, borderRadius: 13, flex: "none", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: T.font.mono, fontWeight: 700, fontSize: 12, background: r.rank <= 3 ? MEDAL[r.rank - 1] : T.sunk, color: r.rank <= 3 ? "#FFFFFF" : T.ink2 }}>{r.rank}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: T.ink, fontWeight: r.me ? 700 : 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}{r.me ? " (you)" : ""}</span>
              <span style={{ fontSize: 11.5, color: T.ink3 }}>{r.wins}W · {r.battles}</span>
              <span style={{ width: 44, textAlign: "right", fontFamily: T.font.mono, fontWeight: 700, color: T.ink }}>{pts(r.points)}</span>
            </div>
          ))}
          {data.top.length > 10 && (
            <button onClick={() => setAll((a) => !a)} style={{ marginTop: 6, background: "none", border: "none", color: T.goldDark, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
              {all ? "Show top 10" : `Show top ${data.top.length}`}
            </button>
          )}
        </div>
      )}

      {data.me && !data.me.listed && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", background: T.goldSoft, borderRadius: 10, fontSize: 13, color: T.ink }}>
          <b>#{data.me.rank}</b><span style={{ flex: 1 }}>You</span><span style={{ fontFamily: T.font.mono, fontWeight: 700 }}>{pts(data.me.points)} pts</span>
        </div>
      )}

      {data.last.top.length > 0 && (
        <div style={{ borderTop: `1px solid ${T.rule}`, paddingTop: 10 }}>
          <div style={{ ...label, marginBottom: 6 }}>{monthName(data.last.month)} champions</div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {data.last.top.map((r) => (
              <span key={r.rank} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, padding: "4px 10px", borderRadius: 999, background: T.sunk, color: T.ink }}>
                <Crown size={12} color={MEDAL[r.rank - 1]} /> {r.name} · {pts(r.points)}
              </span>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
