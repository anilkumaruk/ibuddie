import { useState } from "react";
import { Loader2, Plus, Pencil, Trash2 } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, Modal, Field } from "../college/ui.jsx";
import { NOTICE_TONES, NOTICE_AUDIENCES } from "../../lib/adminOps.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Pill, Empty } from "./kit.jsx";
import { NoticeCard } from "../NoticeBanner.jsx";

// Notices: a banner at the top of the student app (exam dates, new videos, downtime). The
// newest live notice shows as the banner; all live ones are listed under the bell. Students
// load them through a CDN-cached endpoint, so changes take up to ~5 minutes to appear.

const TONE_LABEL = { info: "General", exam: "Exam date", new: "New in iBuddie", warning: "Important" };
const toLocal = (ms) => (ms ? new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (s) => (s ? new Date(s).getTime() : null);

function Editor({ notice, onClose, onSaved }) {
  const [f, setF] = useState(() => ({
    title: notice?.title || "", body: notice?.body || "", link: notice?.link || "", linkLabel: notice?.linkLabel || "",
    tone: notice?.tone || "info", audience: notice?.audience || "all", active: notice?.active !== false,
    startsAt: toLocal(notice?.startsAt || Date.now()), endsAt: toLocal(notice?.endsAt),
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  async function save() {
    setBusy(true);
    setError("");
    try {
      await callAdmin("notice-save", { ...f, id: notice?.id, startsAt: fromLocal(f.startsAt), endsAt: fromLocal(f.endsAt) });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={notice ? "Edit notice" : "New notice"} onClose={onClose} width={560}>
      <ErrorNote>{error}</ErrorNote>
      <Field label="Title"><input value={f.title} onChange={set("title")} maxLength={90} placeholder="KCET 2027 is on 18 April" style={input} /></Field>
      <Field label="Message (optional)"><textarea value={f.body} onChange={set("body")} maxLength={500} rows={3} placeholder="Revise with the new Physics videos in AI Lecture." style={{ ...input, resize: "vertical" }} /></Field>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <Field label="Kind"><select value={f.tone} onChange={set("tone")} style={input}>{NOTICE_TONES.map((t) => <option key={t} value={t}>{TONE_LABEL[t]}</option>)}</select></Field>
        <Field label="Show to"><select value={f.audience} onChange={set("audience")} style={input}>{NOTICE_AUDIENCES.map((a) => <option key={a} value={a}>{a === "all" ? "All students" : `${a} students`}</option>)}</select></Field>
        <Field label="Link (optional)" hint="https://… or an app path like /lecture"><input value={f.link} onChange={set("link")} style={input} /></Field>
        <Field label="Button text"><input value={f.linkLabel} onChange={set("linkLabel")} maxLength={30} placeholder="Open" style={input} /></Field>
        <Field label="Show from"><input type="datetime-local" value={f.startsAt} onChange={set("startsAt")} style={input} /></Field>
        <Field label="Hide after (optional)"><input type="datetime-local" value={f.endsAt} onChange={set("endsAt")} style={input} /></Field>
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: TEXT, marginBottom: 14 }}>
        <input type="checkbox" checked={f.active} onChange={set("active")} /> Published
      </label>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: MUTED, marginBottom: 6 }}>PREVIEW</div>
      <NoticeCard notice={{ ...f, linkLabel: f.linkLabel || (f.link ? "Open" : null) }} preview />
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy}>{busy && <Loader2 size={14} className="spin" />} Save</Button>
      </div>
    </Modal>
  );
}

export default function Notices() {
  const { data, error, busy, reload } = useAdminData("notices");
  const [editing, setEditing] = useState(null); // null | "new" | notice
  async function remove(n) {
    if (!window.confirm(`Delete "${n.title}"? This can't be undone. (To hide it for now, edit it and untick Published.)`)) return;
    try {
      await callAdmin("notice-delete", { id: n.id });
      reload();
    } catch (e) {
      alert(e.message);
    }
  }
  return (
    <div>
      <PageHeader title="Notices" subtitle="A banner at the top of the student app. Changes reach students within ~5 minutes." busy={busy} onRefresh={reload}>
        <Button onClick={() => setEditing("new")}><Plus size={14} /> New notice</Button>
      </PageHeader>
      <div style={panel}>
        {!data ? <Loading error={error} /> : data.items.length ? data.items.map((n) => (
          <div key={n.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 0", borderBottom: `1px solid ${BORDER}` }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, fontSize: 13.5, color: TEXT }}>{n.title}</span>
                {n.live ? <Pill tone="green">Showing now</Pill> : n.active === false ? <Pill>Hidden</Pill> : n.startsAt > Date.now() ? <Pill tone="gold">Scheduled</Pill> : <Pill>Ended</Pill>}
                <Pill>{TONE_LABEL[n.tone] || n.tone}</Pill>
                {n.audience && n.audience !== "all" && <Pill>{n.audience}</Pill>}
              </div>
              <div style={{ fontSize: 12, color: MUTED, marginTop: 3 }}>
                {fmtDate(n.startsAt, true)}{n.endsAt ? ` → ${fmtDate(n.endsAt, true)}` : " onwards"}{n.body ? ` · ${n.body.slice(0, 80)}${n.body.length > 80 ? "…" : ""}` : ""}
              </div>
            </div>
            <Button small variant="secondary" onClick={() => setEditing(n)}><Pencil size={12} /> Edit</Button>
            <Button small variant="ghost" onClick={() => remove(n)}><Trash2 size={13} /></Button>
          </div>
        )) : <Empty>No notices yet. Add one for exam dates, new videos or planned downtime.</Empty>}
      </div>
      {editing && <Editor notice={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
    </div>
  );
}
