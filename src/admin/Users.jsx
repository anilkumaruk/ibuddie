import { useState, useEffect, useCallback } from "react";
import { Loader2, Search, RefreshCw } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, GREEN, panel, input, fmtDate, timeAgo } from "../college/theme.js";
import { Button, ErrorNote, Modal } from "../college/ui.jsx";
import { callAdmin } from "./api.js";

// Users: every Firebase Auth account (read-only for now), searchable, with a detail view of
// the student's subscription, streak and college. Listing costs no Firestore reads; opening a
// student costs two.

function Detail({ uid, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    callAdmin("user-detail", { uid }).then(setD).catch((e) => setError(e.message));
  }, [uid]);
  const subs = d ? Object.entries(d.subscriptions || {}) : [];
  const row = (label, value) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 13 }}>
      <span style={{ color: MUTED }}>{label}</span><span style={{ color: TEXT, textAlign: "right", wordBreak: "break-all" }}>{value}</span>
    </div>
  );
  return (
    <Modal title={d?.user.name || d?.user.email || d?.user.phone || "Student"} onClose={onClose} width={480}>
      <ErrorNote>{error}</ErrorNote>
      {!d && !error && <div style={{ padding: 20, textAlign: "center" }}><Loader2 size={18} color={MUTED} className="spin" /></div>}
      {d && (
        <div>
          {row("Email", d.user.email || "–")}
          {row("Phone", d.user.phone || "–")}
          {row("Signs in with", d.user.method)}
          {row("Joined", fmtDate(d.user.createdAt, true) || "–")}
          {row("Last seen", d.user.lastSeenAt ? timeAgo(d.user.lastSeenAt) : "–")}
          {row("Subscription", subs.filter(([, s]) => s?.active).map(([k, s]) => `${k}${s.expiresAt ? ` until ${fmtDate(s.expiresAt, true)}` : ""}`).join(", ") || "Free")}
          {row("Study streak", d.streak ? `${d.streak.current || 0} days (best ${d.streak.longest || 0})` : "–")}
          {row("Activity", d.stats ? `${d.stats.xp} XP · ${d.stats.doubts} doubts asked · ${d.stats.tests} tests` : "–")}
          {row("College", d.college ? `${d.college.role} · ${d.college.collegeId}` : "–")}
          {row("Account", d.user.disabled ? "Disabled" : "Active")}
          {row("User ID", <span style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 11.5 }}>{d.user.uid}</span>)}
        </div>
      )}
    </Modal>
  );
}

export default function Users({ isMobile }) {
  const [query, setQuery] = useState("");
  const [guests, setGuests] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);

  const load = useCallback(async (q, g) => {
    setBusy(true);
    setError("");
    try {
      setData(await callAdmin("users", { query: q, includeGuests: g }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => load(query, guests), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [query, guests, load]);

  return (
    <div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 800, color: TEXT }}>Users</div>
          <div style={{ fontSize: 13, color: MUTED, marginTop: 4 }}>{data ? `${data.matched.toLocaleString("en-IN")} of ${data.total.toLocaleString("en-IN")} ${guests ? "accounts" : "students"}${data.matched > data.users.length ? ` · showing newest ${data.users.length}` : ""}` : "Loading…"}</div>
        </div>
        <Button variant="secondary" onClick={() => load(query, guests)} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} Refresh</Button>
      </div>

      <div style={panel}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ position: "relative", flex: 1, minWidth: 200 }}>
            <Search size={14} color={MUTED} style={{ position: "absolute", left: 10, top: 11 }} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, phone or user ID" style={{ ...input, paddingLeft: 30 }} />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: TEXT, cursor: "pointer" }}>
            <input type="checkbox" checked={guests} onChange={(e) => setGuests(e.target.checked)} /> Include guest sessions
          </label>
        </div>
        <ErrorNote>{error}</ErrorNote>

        {!isMobile && (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1.6fr) 90px 110px 100px", gap: 12, fontSize: 11.5, fontWeight: 700, color: MUTED, padding: "8px 0", borderBottom: `1px solid ${BORDER}` }}>
            <span>Name</span><span>Email / phone</span><span>Sign-in</span><span>Joined</span><span>Last seen</span>
          </div>
        )}
        {data?.users.map((u) => (
          <div key={u.uid} onClick={() => setOpen(u.uid)} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr auto" : "minmax(0,2fr) minmax(0,1.6fr) 90px 110px 100px", gap: 12, padding: "10px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, cursor: "pointer", alignItems: "center" }}>
            <span style={{ color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {u.name || <span style={{ color: MUTED, fontWeight: 400 }}>No name</span>}
              {u.disabled && <span style={{ fontSize: 11, color: MUTED, marginLeft: 6 }}>(disabled)</span>}
              {isMobile && <div style={{ fontSize: 12, color: MUTED, fontWeight: 400 }}>{u.email || u.phone}</div>}
            </span>
            {!isMobile && <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u.email || u.phone || "–"}</span>}
            <span style={{ fontSize: 12, color: u.method === "Guest" ? MUTED : TEXT }}><span style={{ background: PAPER, borderRadius: 6, padding: "2px 7px" }}>{u.method}</span></span>
            {!isMobile && <span style={{ color: MUTED }}>{fmtDate(u.createdAt, true)}</span>}
            {!isMobile && <span style={{ color: u.lastSeenAt && Date.now() - u.lastSeenAt < 86400000 ? GREEN : MUTED }}>{timeAgo(u.lastSeenAt) || "–"}</span>}
          </div>
        ))}
        {data && data.users.length === 0 && <div style={{ padding: 24, textAlign: "center", fontSize: 13, color: MUTED }}>No users match.</div>}
      </div>
      {open && <Detail uid={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
