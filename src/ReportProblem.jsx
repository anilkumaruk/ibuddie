import { useState, useEffect } from "react";
import { X, Loader2, Send, CheckCircle2 } from "lucide-react";
import { callFeedback } from "./supportApi.js";
import { FEEDBACK_CATEGORIES } from "../lib/adminOps.js";

// "Report a problem" + "My reports" for students (main app) and "Contact support" for college
// staff (staff portal, source="staff"). Messages go to the admin panel's Feedback inbox and
// the team's replies come back here.

const C = { text: "#2B2018", muted: "#8C7D6B", line: "#E4E2DA", accent: "#4A32C2", soft: "#F1EEFD", page: "#FAF9F5" };
const field = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, border: `1px solid ${C.line}`, fontSize: 13.5, color: C.text, background: "#FFFFFF", fontFamily: "inherit" };
const btn = (primary) => ({ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 16px", borderRadius: 10, border: primary ? "none" : `1px solid ${C.line}`, background: primary ? C.accent : "#FFFFFF", color: primary ? "#FFFFFF" : C.text, fontSize: 13.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" });
const STATUS_TEXT = { open: "Waiting for the team", replied: "The team replied", resolved: "Resolved" };

function NewReport({ source, page, onSent }) {
  const [category, setCategory] = useState(source === "staff" ? "college" : "bug");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send() {
    setBusy(true);
    setError("");
    try {
      await callFeedback("submit", { category, message, page, source, userAgent: navigator.userAgent });
      onSent();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: C.text, marginBottom: 6 }}>What's it about?</label>
      <select value={category} onChange={(e) => setCategory(e.target.value)} style={{ ...field, marginBottom: 12 }}>
        {Object.entries(FEEDBACK_CATEGORIES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
      <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: C.text, marginBottom: 6 }}>Tell us what happened</label>
      <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={2000} placeholder={source === "staff" ? "Your question for the iBuddie team…" : "What were you doing, and what went wrong? Mention the subject or question if it's about an answer."} style={{ ...field, resize: "vertical" }} />
      {error && <div style={{ fontSize: 12.5, color: "#B23B3B", marginTop: 8 }}>{error}</div>}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 12, gap: 10 }}>
        <span style={{ fontSize: 11.5, color: C.muted }}>We'll reply here{page ? ` · sent from ${page}` : ""}</span>
        <button onClick={send} disabled={busy || message.trim().length < 5} style={{ ...btn(true), opacity: busy || message.trim().length < 5 ? 0.55 : 1 }}>
          {busy ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Send
        </button>
      </div>
    </div>
  );
}

function MyReports({ onSeen }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [reply, setReply] = useState({});
  const [busy, setBusy] = useState("");
  const load = () => callFeedback("mine").then((d) => {
    setData(d);
    const unread = d.items.filter((i) => i.unread).map((i) => i.id);
    if (unread.length) callFeedback("seen", { ids: unread }).then(onSeen).catch(() => {});
    else onSeen?.();
  }).catch((e) => setError(e.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);
  async function send(id) {
    setBusy(id);
    try {
      await callFeedback("reply", { id, text: reply[id] });
      setReply((r) => ({ ...r, [id]: "" }));
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  if (error) return <div style={{ fontSize: 13, color: "#B23B3B" }}>{error}</div>;
  if (!data) return <div style={{ padding: 24, textAlign: "center" }}><Loader2 size={18} color={C.muted} className="spin" /></div>;
  if (!data.items.length) return <div style={{ fontSize: 13, color: C.muted, padding: "16px 0" }}>You haven't sent any reports yet.</div>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {data.items.map((r) => (
        <div key={r.id} style={{ background: "#FFFFFF", border: `1px solid ${r.unread ? "#DCD5F8" : C.line}`, borderRadius: 12, padding: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11.5, color: C.muted, marginBottom: 6 }}>
            <span>{FEEDBACK_CATEGORIES[r.category] || "Report"} · {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
            <span style={{ fontWeight: 700, color: r.status === "replied" ? C.accent : r.status === "resolved" ? "#2F6B4A" : C.muted }}>{STATUS_TEXT[r.status] || r.status}</span>
          </div>
          <div style={{ fontSize: 13, color: C.text, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{r.message}</div>
          {r.replies.map((m, i) => (
            <div key={i} style={{ marginTop: 8, padding: "8px 10px", borderRadius: 10, background: m.from === "team" ? C.soft : C.page, fontSize: 12.5, color: C.text, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: m.from === "team" ? C.accent : C.muted, marginBottom: 2 }}>{m.from === "team" ? "iBuddie team" : "You"}</div>
              {m.text}
            </div>
          ))}
          {r.status !== "resolved" && (
            <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
              <input value={reply[r.id] || ""} onChange={(e) => setReply((x) => ({ ...x, [r.id]: e.target.value }))} placeholder="Add a reply…" style={{ ...field, padding: "8px 10px", fontSize: 13 }} />
              <button onClick={() => send(r.id)} disabled={!reply[r.id]?.trim() || busy === r.id} style={{ ...btn(false), padding: "8px 12px", opacity: reply[r.id]?.trim() ? 1 : 0.5 }}>
                {busy === r.id ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function ReportProblem({ onClose, source = "student", page, startOn = "new", onSeen }) {
  const [tab, setTab] = useState(startOn);
  const [sent, setSent] = useState(false);
  const title = source === "staff" ? "Contact iBuddie support" : "Report a problem";
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(23,20,15,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <style>{".spin { animation: rpSpin 0.9s linear infinite; } @keyframes rpSpin { to { transform: rotate(360deg); } }"}</style>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(520px, 100%)", maxHeight: "88vh", overflowY: "auto", background: C.page, borderRadius: 16, padding: 20, boxSizing: "border-box", fontFamily: "inherit" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
          <div style={{ flex: 1, fontSize: 16, fontWeight: 800, color: C.text }}>{title}</div>
          <X size={20} color={C.muted} style={{ cursor: "pointer" }} onClick={onClose} />
        </div>
        <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
          {[["new", source === "staff" ? "New message" : "New report"], ["mine", source === "staff" ? "My messages" : "My reports"]].map(([k, label]) => (
            <button key={k} onClick={() => { setTab(k); setSent(false); }} style={{ ...btn(false), padding: "6px 12px", fontSize: 12.5, background: tab === k ? C.text : "#FFFFFF", color: tab === k ? "#FFFFFF" : C.text, border: tab === k ? "none" : `1px solid ${C.line}` }}>{label}</button>
          ))}
        </div>
        {tab === "new" && (sent ? (
          <div style={{ textAlign: "center", padding: "18px 6px" }}>
            <CheckCircle2 size={34} color="#2F6B4A" />
            <div style={{ fontSize: 15, fontWeight: 700, color: C.text, marginTop: 8 }}>Thanks — we've got it.</div>
            <div style={{ fontSize: 13, color: C.muted, marginTop: 4, lineHeight: 1.5 }}>The iBuddie team reads every message. You'll see our reply under {source === "staff" ? "My messages" : "My reports"}, and the bell will show a dot.</div>
            <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 16 }}>
              <button onClick={() => setTab("mine")} style={btn(false)}>See {source === "staff" ? "my messages" : "my reports"}</button>
              <button onClick={onClose} style={btn(true)}>Done</button>
            </div>
          </div>
        ) : <NewReport source={source} page={page} onSent={() => setSent(true)} />)}
        {tab === "mine" && <MyReports onSeen={onSeen} />}
      </div>
    </div>
  );
}
