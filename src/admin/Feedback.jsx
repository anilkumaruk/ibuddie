import { useState } from "react";
import { Loader2, Send, CheckCircle2, RotateCcw } from "lucide-react";
import { TEXT, MUTED, BORDER, PAPER, panel, input, fmtDate, timeAgo } from "../college/theme.js";
import { Button, ErrorNote, Modal } from "../college/ui.jsx";
import { FEEDBACK_CATEGORIES } from "../../lib/adminOps.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Tabs, Pill, Empty } from "./kit.jsx";

// Feedback inbox: "Report a problem" from students and "Contact support" from college staff.
// A reply shows up for them under "My reports" with a dot until they open it.

const STATUS_TONE = { open: "gold", replied: "grey", resolved: "green" };

export function TicketThread({ item, onDone }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function run(kind) {
    setBusy(kind);
    setError("");
    try {
      if (kind === "reopen") await callAdmin("feedback-status", { id: item.id, status: "open" });
      else if (kind === "resolve" && !text.trim()) await callAdmin("feedback-status", { id: item.id, status: "resolved" });
      else await callAdmin("feedback-reply", { id: item.id, text, resolve: kind === "resolve" });
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  const bubble = (from, body, at, by) => (
    <div style={{ display: "flex", justifyContent: from === "team" ? "flex-end" : "flex-start", marginTop: 10 }}>
      <div style={{ maxWidth: "85%", background: from === "team" ? "#EEEAFD" : "#FFFFFF", border: `1px solid ${BORDER}`, borderRadius: 12, padding: "9px 12px" }}>
        <div style={{ fontSize: 13, color: TEXT, whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{body}</div>
        <div style={{ fontSize: 11, color: MUTED, marginTop: 4 }}>{from === "team" ? by || "iBuddie team" : item.name || "Student"} · {fmtDate(at)} {new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</div>
      </div>
    </div>
  );
  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
        <Pill tone={STATUS_TONE[item.status]}>{item.status}</Pill>
        <Pill>{FEEDBACK_CATEGORIES[item.category] || item.category}</Pill>
        <Pill tone={item.source === "staff" ? "ink" : "grey"}>{item.source === "staff" ? `College staff${item.role ? ` · ${item.role}` : ""}` : item.guest ? "Guest" : "Student"}</Pill>
      </div>
      <div style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.5 }}>
        {[item.name, item.email, item.phone].filter(Boolean).join(" · ") || "No contact details"}
        {item.collegeName ? <> · {item.collegeName}</> : null}
        {item.page ? <> · on <b>{item.page}</b></> : null}
      </div>
      {item.userAgent && <div style={{ fontSize: 11, color: MUTED, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.userAgent}</div>}
      <div style={{ background: PAPER, borderRadius: 12, padding: "4px 12px 12px", marginTop: 10 }}>
        {bubble("user", item.message, item.createdAt)}
        {(item.replies || []).map((r, i) => <div key={i}>{bubble(r.from, r.text, r.at, r.by)}</div>)}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder="Write a reply — they'll see it in the app under My reports" style={{ ...input, marginTop: 12, resize: "vertical" }} />
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10, flexWrap: "wrap" }}>
        {item.status === "resolved"
          ? <Button variant="secondary" small onClick={() => run("reopen")} disabled={!!busy}><RotateCcw size={13} /> Reopen</Button>
          : <Button variant="secondary" small onClick={() => run("resolve")} disabled={!!busy}>{busy === "resolve" ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}{text.trim() ? "Reply & resolve" : "Mark resolved"}</Button>}
        <Button small onClick={() => run("reply")} disabled={!!busy || !text.trim()}>{busy === "reply" ? <Loader2 size={13} className="spin" /> : <Send size={13} />} Send reply</Button>
      </div>
    </div>
  );
}

export default function Feedback({ isMobile, onBadgeChange }) {
  const [status, setStatus] = useState("open");
  const [source, setSource] = useState("");
  const { data, error, busy, reload } = useAdminData("feedback", { status, source }, [status, source]);
  const [open, setOpen] = useState(null);
  return (
    <div>
      <PageHeader title="Feedback inbox" subtitle="Problems reported by students, and support requests from college staff." busy={busy} onRefresh={reload}>
        <select value={source} onChange={(e) => setSource(e.target.value)} style={{ ...input, width: "auto" }}>
          <option value="">Everyone</option>
          <option value="student">Students</option>
          <option value="staff">College staff</option>
        </select>
      </PageHeader>
      <div style={panel}>
        <Tabs value={status} onChange={setStatus} tabs={[
          { key: "open", label: "Open", count: data?.counts.open },
          { key: "replied", label: "Replied", count: data?.counts.replied },
          { key: "resolved", label: "Resolved" },
          { key: "", label: "All" },
        ]} />
        {!data ? <Loading error={error} /> : data.items.length ? data.items.map((f) => (
          <div key={f.id} onClick={() => setOpen(f)} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(0,1fr) 150px 90px", gap: 10, padding: "11px 0", borderBottom: `1px solid ${BORDER}`, cursor: "pointer", alignItems: "center" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {f.name || f.email || f.phone || "Someone"}
                {f.source === "staff" && <span style={{ marginLeft: 6 }}><Pill tone="ink">{f.collegeName || "College"}</Pill></span>}
                {(f.replies || []).length > 0 && <span style={{ fontSize: 11.5, color: MUTED, fontWeight: 400 }}> · {(f.replies || []).length} repl{(f.replies || []).length === 1 ? "y" : "ies"}</span>}
              </div>
              <div style={{ fontSize: 12.5, color: MUTED, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.message}</div>
            </div>
            {!isMobile && <span style={{ fontSize: 12, color: MUTED }}>{FEEDBACK_CATEGORIES[f.category] || f.category}</span>}
            <span style={{ fontSize: 12, color: MUTED, textAlign: isMobile ? "left" : "right" }}>{timeAgo(f.updatedAt || f.createdAt)}</span>
          </div>
        )) : <Empty>{status === "open" ? "Nothing waiting." : "No messages here."}</Empty>}
        {data?.capped && <div style={{ fontSize: 12, color: MUTED, marginTop: 10 }}>Showing the newest 200 messages.</div>}
      </div>
      {open && (
        <Modal title="Message" onClose={() => setOpen(null)} width={560}>
          <TicketThread item={open} onDone={() => { setOpen(null); reload(); onBadgeChange?.(); }} />
        </Modal>
      )}
    </div>
  );
}
