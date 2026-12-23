import { useState, useEffect, useCallback } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { TEXT, MUTED, BORDER, RED, panel, input, timeAgo } from "../college/theme.js";
import { Button, ErrorNote } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { Tabs, Empty } from "./kit.jsx";
import { Detail } from "./Users.jsx";
import { PLAN_LABELS } from "../../lib/plans.js";

// Follow up: students worth contacting.
//   Inactive    — used the app, then not seen for 7+ days (win them back).
//   Limits hit  — refused at a plan limit (they want more: upgrade leads).
// Click a student for their details, recent questions, weak chapters and actions.

const planLabel = (p) => (p && p !== "free" && p !== "guest" ? PLAN_LABELS[p] || p : p === "guest" ? "Guest" : "Free");
const contact = (u) => [u.email, u.phone].filter(Boolean).join(" · ") || "–";

function Row({ u, cols, isMobile, onOpen, children }) {
  return (
    <div onClick={() => onOpen(u.uid)} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : cols, gap: isMobile ? 4 : 12, padding: "10px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, cursor: "pointer", alignItems: "center" }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.name || u.email || u.phone || u.uid}</div>
        <div style={{ color: MUTED, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{contact(u)}</div>
      </div>
      {children}
    </div>
  );
}

function Header({ cols, labels }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: cols, gap: 12, fontSize: 11.5, fontWeight: 700, color: MUTED, padding: "8px 0", borderBottom: `1px solid ${BORDER}` }}>
      {labels.map((l) => <span key={l}>{l}</span>)}
    </div>
  );
}

function Inactive({ isMobile, onOpen }) {
  const [days, setDays] = useState(7);
  const [all, setAll] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setData(null);
    setError("");
    callAdmin("follow-up-inactive", { days, all }).then(setData).catch((e) => setError(e.message));
  }, [days, all]);
  useEffect(() => { load(); }, [load]);
  const cols = "minmax(0,2fr) 90px 110px 120px";
  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10, fontSize: 13, color: TEXT }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
          Not seen for
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...input, width: "auto", padding: "6px 8px" }}>
            {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d}+ days</option>)}
          </select>
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Include students who never used AI
        </label>
        <Button small variant="secondary" onClick={load}><RefreshCw size={13} /> Refresh</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <div style={{ padding: 20, textAlign: "center" }}><Loader2 size={18} color={MUTED} className="spin" /></div>}
      {data && (
        <>
          <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 6 }}>{data.total} students not seen for {data.minDays}–60 days{data.total > data.users.length ? ` · showing ${data.users.length}` : ""}</div>
          {data.users.length === 0 ? <Empty>No one. Everyone's been back recently.</Empty> : (
            <>
              {!isMobile && <Header cols={cols} labels={["Student", "Plan", "AI calls", "Last seen"]} />}
              {data.users.map((u) => (
                <Row key={u.uid} u={u} cols={cols} isMobile={isMobile} onOpen={onOpen}>
                  <span style={{ color: TEXT }}>{planLabel(u.plan)}</span>
                  <span style={{ color: MUTED }}>{u.aiCalls || 0}</span>
                  <span style={{ color: TEXT }}>{timeAgo(u.lastSeenAt)}</span>
                </Row>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}

function Limits({ isMobile, onOpen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setData(null);
    setError("");
    callAdmin("follow-up-limits").then(setData).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);
  const cols = "minmax(0,2fr) 90px minmax(0,2fr) 60px 110px";
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, fontSize: 12.5, color: MUTED }}>
        <span>Students refused at a plan limit, most recent first. Recorded from this update on.</span>
        <Button small variant="secondary" onClick={load}><RefreshCw size={13} /> Refresh</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <div style={{ padding: 20, textAlign: "center" }}><Loader2 size={18} color={MUTED} className="spin" /></div>}
      {data && (data.users.length === 0 ? <Empty>No one has hit a limit yet.</Empty> : (
        <>
          {!isMobile && <Header cols={cols} labels={["Student", "Plan", "Limit", "Times", "Last hit"]} />}
          {data.users.map((u) => (
            <Row key={u.uid} u={u} cols={cols} isMobile={isMobile} onOpen={onOpen}>
              <span style={{ color: TEXT }}>{u.method === "Guest" ? "Guest" : planLabel(u.plan)}</span>
              <span style={{ color: TEXT }}>{u.features.map((f) => `${f.label}${u.features.length > 1 ? ` (${f.n})` : ""}`).join(", ")}</span>
              <span style={{ color: u.count >= 5 ? RED : TEXT, fontWeight: u.count >= 5 ? 700 : 400 }}>{u.count}</span>
              <span style={{ color: TEXT }}>{timeAgo(u.lastAt)}</span>
            </Row>
          ))}
        </>
      ))}
    </div>
  );
}

export default function FollowUp({ isMobile }) {
  const [tab, setTab] = useState("inactive");
  const [open, setOpen] = useState(null);
  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>Follow up</div>
        <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>Students worth a message: those who stopped coming, and those who want more than their plan gives.</div>
      </div>
      <div style={panel}>
        <Tabs tabs={[{ key: "inactive", label: "Inactive" }, { key: "limits", label: "Limits hit" }]} value={tab} onChange={setTab} />
        {tab === "inactive" ? <Inactive isMobile={isMobile} onOpen={setOpen} /> : <Limits isMobile={isMobile} onOpen={setOpen} />}
      </div>
      {open && <Detail uid={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
