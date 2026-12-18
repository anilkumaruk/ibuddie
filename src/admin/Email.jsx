import { useMemo, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { TEXT, MUTED, panel, input, fmtDate, timeAgo } from "../college/theme.js";
import { Button, ErrorNote, Field } from "../college/ui.jsx";
import { EMAIL_AUDIENCES, SUBJECT_MAX, BODY_MAX, announcementEmail } from "../../lib/email.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Pill, Empty, Alert, num } from "./kit.jsx";

// Email: announcements to students who signed in with an email (Google / email sign-in), plus
// the automatic emails' daily log. Resend's free plan sends 100 a day; bigger announcements
// carry on automatically over the next days. See lib/emailJobs.js.

export default function Email() {
  const { data, error, busy, reload } = useAdminData("email-overview");
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [audience, setAudience] = useState("all");
  const [testEmail, setTestEmail] = useState("");
  const [sending, setSending] = useState(null); // "test" | "all"
  const [note, setNote] = useState(null);
  const [err, setErr] = useState("");

  const preview = useMemo(() => {
    try {
      return announcementEmail({ subject: subject || "Subject", text: text || "Your message appears here.", unsubscribeUrl: "#" }).html;
    } catch {
      return "";
    }
  }, [subject, text]);

  async function run(kind) {
    setErr("");
    setNote(null);
    if (kind === "all" && !window.confirm(`Email this to ${EMAIL_AUDIENCES[audience].toLowerCase()}? It can't be taken back.`)) return;
    setSending(kind);
    try {
      const r = await callAdmin("email-campaign", { subject, text, audience, testEmail: kind === "test" ? testEmail : undefined });
      setNote(kind === "test" ? `Test sent to ${testEmail}.` : `Sending to ${num(r.total)} students: ${num(r.sent)} sent now${r.left ? `, ${num(r.left)} more over the next days (daily limit)` : ""}.`);
      reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSending(null);
    }
  }

  const ready = subject.trim() && text.trim();
  return (
    <div>
      <PageHeader title="Email" subtitle="Announcements, weekly summaries, welcome and plan emails — sent through Resend." busy={busy} onRefresh={reload} />
      {!data ? <Loading error={error} /> : (
        <>
          {!data.configured && <Alert tone="gold">Email isn't connected yet. Add <b>RESEND_API_KEY</b> in Vercel (Production) and redeploy — see docs/email.md.</Alert>}
          {data.configured && !data.unsubscribe && <Alert tone="gold">Add <b>EMAIL_UNSUB_SECRET</b> in Vercel. Announcements and weekly summaries need an unsubscribe link, so they're held until it's set.</Alert>}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 16 }}>
            <div style={panel}><div style={{ fontSize: 12, color: MUTED }}>Sent today</div><div style={{ fontSize: 24, fontWeight: 700, color: TEXT }}>{num(data.usedToday)} / {num(data.limit)}</div></div>
            <div style={panel}><div style={{ fontSize: 12, color: MUTED }}>From</div><div style={{ fontSize: 14, fontWeight: 600, color: TEXT, marginTop: 8, wordBreak: "break-all" }}>{data.from}</div></div>
          </div>

          <div style={{ ...panel, marginBottom: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 10 }}>Send an announcement</div>
            <ErrorNote>{err}</ErrorNote>
            {note && <div style={{ color: "#1E6B3A", background: "#EEF6F0", borderRadius: 12, padding: "10px 14px", fontSize: 13, marginBottom: 14 }}>{note}</div>}
            <Field label="Subject" hint={`${subject.length}/${SUBJECT_MAX}`}>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={SUBJECT_MAX} placeholder="KCET 2027 registration is open" style={input} />
            </Field>
            <Field label="Message" hint={`${text.length}/${BODY_MAX}. Blank line = new paragraph. Links are clickable.`}>
              <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} maxLength={BODY_MAX} placeholder={"Hi! KCET 2027 registration is open till 15 Jan.\n\nWe've added new Physics lessons in AI Lecture — try them this week."} style={{ ...input, resize: "vertical" }} />
            </Field>
            <Field label="Send to">
              <select value={audience} onChange={(e) => setAudience(e.target.value)} style={input}>
                {Object.entries(EMAIL_AUDIENCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: MUTED, margin: "6px 0" }}>PREVIEW</div>
            {preview && <iframe title="Email preview" sandbox="" srcDoc={preview} style={{ width: "100%", maxWidth: 600, height: 420, border: "1px solid #EEE", borderRadius: 12, marginBottom: 14, background: "#FDF3DC" }} />}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              <Field label="Test on one email first">
                <input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@example.com" type="email" style={{ ...input, width: 220 }} />
              </Field>
              <Button variant="secondary" onClick={() => run("test")} disabled={!ready || !testEmail || !!sending || !data.configured}>{sending === "test" && <Loader2 size={14} className="spin" />} Send test</Button>
              <div style={{ flex: 1 }} />
              <Button onClick={() => run("all")} disabled={!ready || !!sending || !data.configured || !data.unsubscribe}>
                {sending === "all" ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Send to {EMAIL_AUDIENCES[audience].toLowerCase()}
              </Button>
            </div>
          </div>

          <div style={{ ...panel, marginBottom: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 10 }}>Announcements</div>
            {!data.campaigns.length ? <Empty>No announcements yet.</Empty> : data.campaigns.map((c) => (
              <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "8px 0", borderTop: "1px solid #EEE", fontSize: 13, flexWrap: "wrap" }}>
                <Pill tone={c.status === "done" ? "green" : "gold"}>{c.status === "done" ? "Done" : `Sending · ${num(c.left)} left`}</Pill>
                <span style={{ flex: 1, color: TEXT, minWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.subject}</span>
                <span style={{ color: MUTED, whiteSpace: "nowrap" }}>{EMAIL_AUDIENCES[c.audience] || c.audience} · {num(c.sent)}/{num(c.total)} sent{c.failed ? ` · ${num(c.failed)} failed` : ""} · {fmtDate(c.at)}</span>
                {c.firstError && <div style={{ width: "100%", color: "#9B2C2C", fontSize: 12.5 }}>{c.firstError}</div>}
              </div>
            ))}
          </div>

          <div style={panel}>
            <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 4 }}>Automatic emails (daily, 10 am)</div>
            <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 8 }}>Plan receipts and "plan ends in 3 days" reminders, then announcements still in progress, then Sunday summaries (they carry on into the week if the daily limit runs out). Welcome emails go right after sign-up.</div>
            {!data.runs.length ? <Empty>No runs yet.</Empty> : data.runs.map((r) => (
              <div key={r.id} style={{ display: "flex", gap: 10, padding: "7px 0", borderTop: "1px solid #EEE", fontSize: 13, color: TEXT, flexWrap: "wrap" }}>
                <span style={{ color: MUTED, minWidth: 70 }}>{timeAgo(r.at)}</span>
                <span>Receipts {num(r.receipts?.sent || 0)}</span>
                <span>Reminders {num(r.reminders?.sent || 0)}</span>
                <span>Announcements {num(r.campaigns?.sent || 0)}</span>
                <span>Weekly {num(r.weekly?.sent || 0)}{r.weekly?.due ? ` of ${num(r.weekly.due)} due` : ""}</span>
                {r.skipped && <span style={{ color: MUTED }}>{r.skipped}</span>}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
