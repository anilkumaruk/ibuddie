import { Sparkles, Loader2, RotateCcw } from "lucide-react";
import { T } from "../theme.js";
import { Card, Button } from "../ui/kit.jsx";

// iBuddie Genius daily check-in (Elite). state: { status: "idle" | "loading" | "done" | "error", text }
export default function GeniusCard({ state, left, onCheckIn }) {
  const done = state.status === "done";
  return (
    <Card style={{ padding: 14, marginTop: 10, borderLeft: `3px solid ${T.gold}`, borderRadius: "6px 16px 16px 6px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: done || state.status === "error" ? 8 : 4 }}>
        <span style={{ width: 26, height: 26, borderRadius: 8, background: T.ink, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
          <Sparkles size={13} color={T.gold} />
        </span>
        <span style={{ fontSize: 14, fontWeight: 600, color: T.ink, flex: 1 }}>iBuddie Genius · today's check-in</span>
      </div>
      {done && <div style={{ fontSize: 13.5, lineHeight: "21px", color: T.ink2, whiteSpace: "pre-wrap" }}>{state.text}</div>}
      {state.status === "error" && <div style={{ fontSize: 13, color: T.ink3, marginBottom: 8 }}>Genius couldn't check in just now. Nothing was used up.</div>}
      {!done && (
        <>
          {state.status !== "error" && <div style={{ fontSize: 12.5, color: T.ink3, marginBottom: 10 }}>Your plan for today, from your recent tests and doubts.{left != null ? ` ${left} check-ins left this month.` : ""}</div>}
          <Button onClick={onCheckIn} disabled={state.status === "loading" || left === 0} style={{ height: 38, fontSize: 13 }}>
            {state.status === "loading" ? <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} /> : state.status === "error" ? <RotateCcw size={14} /> : <Sparkles size={14} />}
            {state.status === "loading" ? "Checking in…" : state.status === "error" ? "Try again" : left === 0 ? "No check-ins left this month" : "Check in"}
          </Button>
        </>
      )}
    </Card>
  );
}
