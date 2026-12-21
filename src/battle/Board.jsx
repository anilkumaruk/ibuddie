import { T } from "../theme.js";

// Classroom battle leaderboards, shared by the student page and the teacher's host screen.
// dark: on the maroon host screen.

const label = { fontFamily: T.font.mono, fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase" };

export function TopFive({ board, dark }) {
  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6, borderRadius: T.radius.lg, ...(dark ? {} : { background: T.card, border: `1px solid ${T.rule}` }) }}>
      <div style={{ ...label, color: dark ? T.brand.cream : T.ink3 }}>Top 5</div>
      {board.slice(0, 5).map((r, k) => (
        <div key={r.uid} className="ib-row-in" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, color: dark ? T.brand.cream : T.ink, animationDelay: `${k * 60}ms` }}>
          <span style={{ width: 22, fontFamily: T.font.mono, fontWeight: 700, color: k === 0 ? T.gold : dark ? T.brand.cream : T.ink3 }}>{k + 1}</span>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.name}</span>
          <span style={{ fontFamily: T.font.mono, fontWeight: 700 }}>{r.score}</span>
        </div>
      ))}
    </div>
  );
}

export function Podium({ board, dark }) {
  const top = [board[1], board[0], board[2]];
  const heights = [70, 100, 50];
  const fg = dark ? T.brand.cream : T.ink;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 10, marginTop: 8, width: "100%", maxWidth: 380 }}>
      {top.map((r, k) => r ? (
        <div key={r.uid} className="ib-podium" style={{ flex: 1, textAlign: "center", animationDelay: `${[200, 500, 0][k]}ms` }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: fg, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.name}</div>
          <div style={{ fontSize: 12, color: dark ? T.brand.cream : T.ink3, marginBottom: 4 }}>{r.score}</div>
          <div style={{ height: heights[k], borderRadius: "10px 10px 0 0", background: [T.rule2, T.gold, T.goldSoft][k], display: "flex", alignItems: "flex-start", justifyContent: "center", paddingTop: 6, fontFamily: T.font.display, fontWeight: 800, fontSize: 20, color: T.ink }}>
            {[2, 1, 3][k]}
          </div>
        </div>
      ) : <div key={k} style={{ flex: 1 }} />)}
    </div>
  );
}

