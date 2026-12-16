import { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { TEXT, MUTED, panel, input, fmtDate, timeAgo } from "../college/theme.js";
import { Button, ErrorNote, Field } from "../college/ui.jsx";
import { ANNOUNCEMENT_MAX, cleanParam } from "../../lib/whatsapp.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Pill, Empty, Alert, num } from "./kit.jsx";

// WhatsApp: announcements to students and/or parents who turned WhatsApp updates on in
// Settings, the Sunday parent report, and a log of every send. Messages go out as Meta-approved
// templates (ibuddie_announcement etc.) — see docs/whatsapp-templates.md.

const AUDIENCE_LABEL = { students: "Students", parents: "Parents", both: "Students and parents" };
const STATUS = {
  accepted: ["Sent to Meta", "grey"], sent: ["Sent", "grey"], delivered: ["Delivered", "green"],
  read: ["Read", "green"], failed: ["Failed", "red"],
};
const KIND_LABEL = {
  test: "Test", ibuddie_announcement: "Announcement", ibuddie_weekly_report: "Weekly report",
  ibuddie_welcome: "Welcome", ibuddie_parent_welcome: "Parent welcome",
};
const kindLabel = (m) => KIND_LABEL[m.kind] || KIND_LABEL[m.template] || m.template || "Message";
const runLabel = (r) => (r.kind === "weekly" ? "Weekly report" : r.kind === "stop" ? "STOP reply" : AUDIENCE_LABEL[r.audience] || "Announcement");

export default function WhatsApp() {
  const { data, error, busy, reload } = useAdminData("whatsapp-overview");
  const [text, setText] = useState("");
  const [audience, setAudience] = useState("students");
  const [testPhone, setTestPhone] = useState("");
  const [sending, setSending] = useState(null); // "test" | "all" | "weekly"
  const [note, setNote] = useState(null);
  const [err, setErr] = useState("");

  const count = !data ? 0 : audience === "students" ? data.students : audience === "parents" ? data.parents : data.students + data.parents;
  const preview = cleanParam(text, ANNOUNCEMENT_MAX);

  async function run(kind) {
    setErr("");
    setNote(null);
    if (kind === "all" && !window.confirm(`Send this WhatsApp message to about ${count} ${AUDIENCE_LABEL[audience].toLowerCase()}? It can't be taken back.`)) return;
    if (kind === "weekly" && !window.confirm("Send this week's report to every parent now? Parents who already got one in the last 5 days are skipped.")) return;
    setSending(kind);
    try {
      const r = kind === "weekly"
        ? await callAdmin("whatsapp-weekly-now")
        : await callAdmin("whatsapp-broadcast", { text, audience, testPhone: kind === "test" ? testPhone : undefined });
      setNote(kind === "test" ? (data?.webhook ? "Meta accepted it. Press Refresh in a few seconds to see if it was delivered." : "Meta accepted it.") : `Sent ${r.sent}${r.failed ? `, ${r.failed} failed${r.firstError ? ` (${r.firstError})` : ""}` : ""}.`);
      reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSending(null);
    }
  }

  return (
    <div>
      <PageHeader title="WhatsApp" subtitle="Announcements and weekly parent reports, sent only to numbers students added with consent." busy={busy} onRefresh={reload} />
      {!data ? <Loading error={error} /> : (
        <>
          {!data.configured && (
            <Alert tone="gold">WhatsApp isn't connected yet. Add <b>WHATSAPP_TOKEN</b> in Vercel (Production) and redeploy. Messages also need the templates approved in Meta's WhatsApp Manager.</Alert>
          )}
          {data.configured && !data.webhook && (
            <Alert tone="gold">Delivery status is off. Add <b>WHATSAPP_WEBHOOK_SECRET</b> in Vercel and set the callback URL in Meta (see docs/whatsapp-templates.md) to see Delivered / Failed and why, and to handle STOP replies.</Alert>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 16 }}>
            <div style={panel}><div style={{ fontSize: 12, color: MUTED }}>Students with WhatsApp on</div><div style={{ fontSize: 24, fontWeight: 700, color: TEXT }}>{num(data.students)}</div></div>
            <div style={panel}><div style={{ fontSize: 12, color: MUTED }}>Parents getting the weekly report</div><div style={{ fontSize: 24, fontWeight: 700, color: TEXT }}>{num(data.parents)}</div></div>
          </div>

          <div style={{ ...panel, marginBottom: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 10 }}>Send an announcement</div>
            <ErrorNote>{err}</ErrorNote>
            {note && <div style={{ color: "#1E6B3A", background: "#EEF6F0", borderRadius: 12, padding: "10px 14px", fontSize: 13, marginBottom: 14 }}>{note}</div>}
            <Field label="Message" hint={`${preview.length}/${ANNOUNCEMENT_MAX}. New lines are joined with “ · ” (WhatsApp rule for templates).`}>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={ANNOUNCEMENT_MAX + 50} placeholder="KCET 2027 registration is open. Watch the new Physics lessons in AI Lecture." style={{ ...input, resize: "vertical" }} />
            </Field>
            <Field label="Send to">
              <select value={audience} onChange={(e) => setAudience(e.target.value)} style={input}>
                {Object.entries(AUDIENCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: MUTED, margin: "6px 0" }}>PREVIEW</div>
            <div style={{ background: "#E7FCE3", borderRadius: 10, padding: "10px 12px", fontSize: 13.5, color: "#111", whiteSpace: "pre-wrap", maxWidth: 420, marginBottom: 14 }}>
              {"📢 iBuddie update\n\n"}{preview || "…"}{"\n\nOpen iBuddie: ai.ibuddie.in\nReply STOP to stop updates."}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              <Field label="Test on one number first">
                <input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="10-digit mobile" style={{ ...input, width: 180 }} />
              </Field>
              <Button variant="secondary" onClick={() => run("test")} disabled={!preview || !testPhone || !!sending}>{sending === "test" && <Loader2 size={14} className="spin" />} Send test</Button>
              <div style={{ flex: 1 }} />
              <Button onClick={() => run("all")} disabled={!preview || !count || !data.configured || !!sending}>
                {sending === "all" ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Send to {num(count)}
              </Button>
            </div>
          </div>

          <div style={{ ...panel, marginBottom: 16, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: TEXT }}>Weekly parent report</div>
              <div style={{ fontSize: 12.5, color: MUTED }}>Goes out automatically every Sunday at 7 pm. Doubts asked, mock tests, average score and streak for the week.</div>
            </div>
            <Button variant="secondary" onClick={() => run("weekly")} disabled={!data.configured || !data.parents || !!sending}>{sending === "weekly" && <Loader2 size={14} className="spin" />} Send now</Button>
          </div>

          <div style={{ ...panel, marginBottom: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 10 }}>Delivery</div>
            {!data.messages?.length ? <Empty>No messages yet.</Empty> : data.messages.map((m) => {
              const [label, tone] = STATUS[m.status] || [m.status, "grey"];
              return (
                <div key={m.id} style={{ padding: "8px 0", borderTop: "1px solid #EEE", fontSize: 13 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                    <Pill tone={tone} title={m.code ? `Meta error ${m.code}` : undefined}>{label}</Pill>
                    <span style={{ color: TEXT }}>{kindLabel(m)}</span>
                    <span style={{ color: MUTED }}>{m.to || ""}</span>
                    <span style={{ flex: 1 }} />
                    <span style={{ color: MUTED, whiteSpace: "nowrap" }}>{timeAgo(m.statusAt || m.at)}</span>
                  </div>
                  {m.reason && <div style={{ color: "#9B2C2C", fontSize: 12.5, marginTop: 4 }}>{m.reason}{m.code ? ` (code ${m.code})` : ""}</div>}
                </div>
              );
            })}
          </div>

          <div style={panel}>
            <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 10 }}>Recent sends</div>
            {!data.runs.length ? <Empty>Nothing sent yet.</Empty> : data.runs.map((r) => (
              <div key={r.id} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "8px 0", borderTop: "1px solid #EEE", fontSize: 13 }}>
                <Pill tone={r.kind === "weekly" ? "gold" : r.kind === "stop" ? "red" : "green"}>{runLabel(r)}</Pill>
                <span style={{ flex: 1, color: TEXT, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.kind === "stop" ? `${r.to} turned WhatsApp off` : r.text || "—"}</span>
                <span style={{ color: MUTED, whiteSpace: "nowrap" }}>{r.kind === "stop" ? "" : `${r.sent}/${r.due} sent · `}{fmtDate(r.at)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
