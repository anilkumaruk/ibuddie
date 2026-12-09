import { useState } from "react";
import { Loader2, Plus, Copy, Check, RefreshCw, PauseCircle, PlayCircle, Pencil, Trash2, Download, UserMinus } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, sectionTitle, fmtDate } from "../college/theme.js";
import { Button, ErrorNote, Field, Modal, StatTile } from "../college/ui.jsx";
import { PLAN_LABELS } from "../../lib/plans.js";
import { prettyCode } from "../../lib/collegeLicense.js";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Tabs, Pill, Empty, Row, inr, num, downloadText } from "./kit.jsx";

// College plans: a college buys seats on a plan for a period, collects the fee from its own
// students and pays iBuddie. Students join with the college code (Settings → College code on
// ai.ibuddie.in, or the join link) and get that plan until the end date.

const STUDENT_APP = "https://ai.ibuddie.in";
const STATE_TONE = { active: "green", upcoming: "gold", paused: "red", expired: "grey" };
const STATE_LABEL = { active: "Active", upcoming: "Starts later", paused: "Paused", expired: "Ended" };
const PLAN_TONE = { starter: "grey", pro: "ink", elite: "gold" };
const DAY = 86400000;

const toDateInput = (ts) => (ts ? new Date(ts + 5.5 * 3600000).toISOString().slice(0, 10) : "");
// Dates are whole days in India: a plan starts at 00:00 IST and ends at 23:59 IST.
const fromDateInput = (s, endOfDay = false) => (s ? Date.parse(`${s}T${endOfDay ? "23:59:59" : "00:00:00"}+05:30`) : "");
const join = (code) => `${STUDENT_APP}/?collegecode=${code}`;

function useCopy() {
  const [copied, setCopied] = useState("");
  return [copied, (what, value) => navigator.clipboard?.writeText(value).then(() => { setCopied(what); setTimeout(() => setCopied(""), 1600); })];
}

function CodeCard({ lic, onNewCode, busy }) {
  const [copied, copy] = useCopy();
  const message = `Your college has an iBuddie ${PLAN_LABELS[lic.planId]} plan for you until ${fmtDate(lic.expiresAt, true)}.\n\n1. Open ${join(lic.code)}\n2. Sign in\n3. The college code ${prettyCode(lic.code)} is filled in — tap "Join".\n\nOr go to Settings → Subscription & Billing → College code on ${STUDENT_APP}.`;
  return (
    <div style={{ background: "#F7F5EF", borderRadius: 12, padding: "12px 14px", marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 160 }}>
          <div style={{ fontSize: 11, color: MUTED, fontWeight: 600 }}>College code — give this to the college</div>
          <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: "0.14em", color: TEXT, fontFamily: "ui-monospace, monospace" }}>{prettyCode(lic.code)}</div>
          <div style={{ fontSize: 11.5, color: MUTED, wordBreak: "break-all" }}>{join(lic.code)}</div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Button small variant="secondary" onClick={() => copy("code", prettyCode(lic.code))}>{copied === "code" ? <Check size={13} /> : <Copy size={13} />} Code</Button>
          <Button small variant="secondary" onClick={() => copy("link", join(lic.code))}>{copied === "link" ? <Check size={13} /> : <Copy size={13} />} Join link</Button>
          <Button small variant="secondary" onClick={() => copy("msg", message)}>{copied === "msg" ? <Check size={13} /> : <Copy size={13} />} Message for students</Button>
          <Button small variant="secondary" onClick={onNewCode} disabled={busy}><RefreshCw size={13} /> New code</Button>
        </div>
      </div>
    </div>
  );
}

function LicenseForm({ initial, onClose, onSaved }) {
  const now = Date.now();
  const [f, setF] = useState(() => initial ? {
    ...initial, startsAt: toDateInput(initial.startsAt), expiresAt: toDateInput(initial.expiresAt - 1000),
  } : {
    name: "", city: "", planId: "pro", seats: 100, feePerStudent: "", startsAt: toDateInput(now), expiresAt: toDateInput(now + 365 * DAY),
    contactName: "", contactPhone: "", contactEmail: "", notes: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const due = (Number(f.seats) || 0) * (Number(f.feePerStudent) || 0);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const r = await callAdmin("license-save", {
        id: initial?.id, name: f.name, city: f.city, planId: f.planId, seats: Number(f.seats), feePerStudent: f.feePerStudent,
        startsAt: fromDateInput(f.startsAt), expiresAt: fromDateInput(f.expiresAt, true) + 1000,
        contactName: f.contactName, contactPhone: f.contactPhone, contactEmail: f.contactEmail, notes: f.notes,
      });
      onSaved(r);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const two = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0 12px" };
  return (
    <Modal title={initial ? `Edit ${initial.name}` : "New college plan"} onClose={onClose} width={620}>
      <ErrorNote>{error}</ErrorNote>
      <div style={two}>
        <Field label="College name"><input value={f.name} onChange={(e) => set("name", e.target.value)} style={input} placeholder="Sri Sai PU College" /></Field>
        <Field label="City"><input value={f.city} onChange={(e) => set("city", e.target.value)} style={input} /></Field>
        <Field label="Plan students get">
          <select value={f.planId} onChange={(e) => set("planId", e.target.value)} style={input}>
            <option value="starter">Starter</option><option value="pro">Pro</option><option value="elite">Elite</option>
          </select>
        </Field>
        <Field label="Seats (students)" hint={initial?.used ? `${initial.used} already joined` : null}>
          <input type="number" min={Math.max(1, initial?.used || 0)} value={f.seats} onChange={(e) => set("seats", e.target.value)} style={input} />
        </Field>
        <Field label="Starts on"><input type="date" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} style={input} /></Field>
        <Field label="Ends on (last day)"><input type="date" value={f.expiresAt} onChange={(e) => set("expiresAt", e.target.value)} style={input} /></Field>
        <Field label="Fee per student for the whole period (₹)" hint={due ? `College pays ${inr(due)} in total` : "What the college pays iBuddie per seat"}>
          <input type="number" min={0} value={f.feePerStudent} onChange={(e) => set("feePerStudent", e.target.value)} style={input} />
        </Field>
        <Field label="Contact person"><input value={f.contactName} onChange={(e) => set("contactName", e.target.value)} style={input} /></Field>
        <Field label="Contact phone"><input value={f.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} style={input} /></Field>
        <Field label="Contact email"><input value={f.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} style={input} /></Field>
      </div>
      <Field label="Notes (only admins see this)"><textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} style={{ ...input, resize: "vertical" }} /></Field>
      {initial && <div style={{ fontSize: 12, color: MUTED, marginBottom: 12 }}>Changing the plan or dates updates every student who already joined.</div>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : null}{initial ? "Save changes" : "Create plan and code"}</Button>
      </div>
    </Modal>
  );
}

function PaymentForm({ id, onDone }) {
  const [p, setP] = useState({ amount: "", date: toDateInput(Date.now()), method: "Bank transfer", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add() {
    setBusy(true);
    setError("");
    try {
      await callAdmin("license-payment", { id, amount: Number(p.amount), date: fromDateInput(p.date), method: p.method, note: p.note });
      setP((x) => ({ ...x, amount: "", note: "" }));
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ marginBottom: 12 }}>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8, alignItems: "end" }}>
        <Field label="Amount received (₹)"><input type="number" min={1} value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} style={input} /></Field>
        <Field label="Date"><input type="date" value={p.date} onChange={(e) => setP({ ...p, date: e.target.value })} style={input} /></Field>
        <Field label="Method">
          <select value={p.method} onChange={(e) => setP({ ...p, method: e.target.value })} style={input}>
            {["Bank transfer", "UPI", "Cheque", "Cash", "Other"].map((m) => <option key={m}>{m}</option>)}
          </select>
        </Field>
        <Field label="Reference / note"><input value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} style={input} placeholder="UTR, cheque no." /></Field>
      </div>
      <Button small onClick={add} disabled={busy || !p.amount}>{busy ? <Loader2 size={13} className="spin" /> : <Plus size={13} />} Record payment</Button>
    </div>
  );
}

function LicenseDetail({ id, onClose, onChanged }) {
  const { data, error, reload } = useAdminData("license-detail", { id }, [id]);
  const [tab, setTab] = useState("students");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [query, setQuery] = useState("");
  const l = data?.license;

  async function act(name, action, payload, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(name);
    setErr("");
    try {
      await callAdmin(action, { id, ...payload });
      if (action === "license-delete") { onChanged(); onClose(); return; }
      await reload();
      onChanged();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  function exportCsv() {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Name", "Email", "Phone", "Joined"].join(","), ...data.students.map((s) => [s.name, s.email, s.phone, fmtDate(s.joinedAt, true)].map(esc).join(","))];
    downloadText(`${l.name.replace(/[^a-z0-9]+/gi, "-")}-students.csv`, lines.join("\n"));
  }

  const students = (data?.students || []).filter((s) => !query || `${s.name} ${s.email} ${s.phone}`.toLowerCase().includes(query.toLowerCase()));
  const spin = (n) => (busy === n ? <Loader2 size={13} className="spin" /> : null);
  return (
    <Modal title={l?.name || "College plan"} onClose={onClose} width={780}>
      {!data ? <Loading error={error} /> : (
        <div>
          <ErrorNote>{err}</ErrorNote>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
            <Pill tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Pill>
            <Pill tone={PLAN_TONE[l.planId]}>{PLAN_LABELS[l.planId]}</Pill>
            <span style={{ fontSize: 12.5, color: MUTED }}>{l.city ? `${l.city} · ` : ""}{fmtDate(l.startsAt, true)} – {fmtDate(l.expiresAt - 1000, true)}</span>
            <div style={{ flex: 1 }} />
            <Button small variant="secondary" onClick={() => setEditing(true)}><Pencil size={13} /> Edit</Button>
            {l.status === "active"
              ? <Button small variant="danger" disabled={!!busy} onClick={() => act("pause", "license-status", { status: "paused" }, `Pause ${l.name}? All ${l.used} students go back to their own plan (Free unless they pay) until you resume, and nobody can join.`)}>{spin("pause") || <PauseCircle size={13} />} Pause</Button>
              : <Button small disabled={!!busy} onClick={() => act("resume", "license-status", { status: "active" })}>{spin("resume") || <PlayCircle size={13} />} Resume</Button>}
            {l.used === 0 && <Button small variant="danger" disabled={!!busy} onClick={() => act("delete", "license-delete", {}, `Delete ${l.name}'s plan? The code stops working.`)}>{spin("delete") || <Trash2 size={13} />} Delete</Button>}
          </div>
          <CodeCard lic={l} busy={busy === "code"} onNewCode={() => act("code", "license-code", {}, "Make a new code? The old code stops working at once. Students who already joined keep their plan.")} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginBottom: 14 }}>
            <StatTile label="Seats taken" value={`${num(l.used)} / ${num(l.seats)}`} hint={`${num(Math.max(0, l.seats - l.used))} free`} />
            <StatTile label="College pays" value={inr(l.due)} hint={l.feePerStudent ? `${inr(l.feePerStudent)} × ${num(l.seats)} seats` : "No fee set"} />
            <StatTile label="Received" value={inr(l.paid)} hint={`${l.payments.length} payment${l.payments.length === 1 ? "" : "s"}`} />
            <StatTile label="Balance due" value={inr(Math.max(0, l.balance))} hint={l.balance < 0 ? `${inr(-l.balance)} paid extra` : l.balance === 0 && l.due ? "Fully paid" : null} />
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[
            { key: "students", label: "Students", count: data.students.length },
            { key: "payments", label: "Payments", count: l.payments.length },
            { key: "details", label: "Contact & notes" },
          ]} />
          {tab === "students" && (
            <div>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or phone" style={input} />
                {data.students.length > 0 && <Button small variant="secondary" onClick={exportCsv}><Download size={13} /> CSV</Button>}
              </div>
              {students.length ? students.map((s) => (
                <div key={s.uid} style={{ display: "grid", gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1.6fr) 90px auto", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 12.5, alignItems: "center" }}>
                  <span style={{ color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name || "No name"}</span>
                  <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.email || s.phone || "–"}</span>
                  <span style={{ color: MUTED }}>{fmtDate(s.joinedAt, true)}</span>
                  <Button small variant="ghost" disabled={!!busy} onClick={() => act(`rm-${s.uid}`, "license-remove-student", { uid: s.uid }, `Remove ${s.name || "this student"} from ${l.name}'s plan? Their seat becomes free for someone else.`)}>{spin(`rm-${s.uid}`) || <UserMinus size={13} />} Remove</Button>
                </div>
              )) : <Empty>{data.students.length ? "Nobody matches." : "No students have joined yet. Share the code with the college."}</Empty>}
            </div>
          )}
          {tab === "payments" && (
            <div>
              <PaymentForm id={id} onDone={() => { reload(); onChanged(); }} />
              {l.payments.length ? l.payments.map((p) => (
                <div key={p.id} style={{ display: "grid", gridTemplateColumns: "100px 110px minmax(0,1fr) auto", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 12.5, alignItems: "center" }}>
                  <span style={{ color: TEXT, fontWeight: 700 }}>{inr(p.amount)}</span>
                  <span style={{ color: MUTED }}>{fmtDate(p.date, true)}</span>
                  <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.method}{p.note ? ` · ${p.note}` : ""}</span>
                  <Button small variant="ghost" disabled={!!busy} onClick={() => act(`pay-${p.id}`, "license-payment-delete", { paymentId: p.id }, `Delete the ${inr(p.amount)} payment from ${fmtDate(p.date, true)}?`)}>{spin(`pay-${p.id}`) || <Trash2 size={13} />}</Button>
                </div>
              )) : <Empty>No payments recorded yet.</Empty>}
            </div>
          )}
          {tab === "details" && (
            <div>
              <Row label="Contact person">{l.contactName || "–"}</Row>
              <Row label="Phone">{l.contactPhone || "–"}</Row>
              <Row label="Email">{l.contactEmail || "–"}</Row>
              <Row label="Notes">{l.notes || "–"}</Row>
              <Row label="Created">{fmtDate(l.createdAt, true)} by {l.createdBy || "–"}</Row>
            </div>
          )}
          {editing && <LicenseForm initial={l} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); onChanged(); }} />}
        </div>
      )}
    </Modal>
  );
}

export default function CollegePlans({ isMobile }) {
  const { data, error, busy, reload } = useAdminData("licenses");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const [creating, setCreating] = useState(false);
  const all = data?.licenses || [];
  const rows = all.filter((l) => (filter === "all" || l.state === filter || (filter === "due" && l.balance > 0)) && (!query || `${l.name} ${l.city} ${l.code}`.toLowerCase().includes(query.toLowerCase().replace(/-/g, ""))));
  const t = data?.totals;
  const cols = "minmax(0,2fr) 80px 110px 110px 130px 110px";

  return (
    <div>
      <PageHeader title="College plans" subtitle="Colleges buy seats for their students and pay iBuddie; students join with the college code." busy={busy} onRefresh={reload}>
        <Button onClick={() => setCreating(true)}><Plus size={14} /> New college plan</Button>
      </PageHeader>
      {!data ? <Loading error={error} /> : (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, marginBottom: 14 }}>
            <StatTile label="Active college plans" value={num(t.live)} />
            <StatTile label="Students on college plans" value={num(t.used)} hint={`of ${num(t.seats)} seats`} />
            <StatTile label="Received from colleges" value={inr(t.paid)} hint={`of ${inr(t.due)} billed`} />
            <StatTile label="Still to collect" value={inr(Math.max(0, t.due - t.paid))} />
          </div>
          <div style={panel}>
            <Tabs value={filter} onChange={setFilter} tabs={[
              { key: "all", label: "All", count: all.length }, { key: "active", label: "Active" }, { key: "upcoming", label: "Starts later" },
              { key: "paused", label: "Paused" }, { key: "expired", label: "Ended" }, { key: "due", label: "Balance due", count: all.filter((l) => l.balance > 0).length },
            ]} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search college, city or code" style={{ ...input, marginBottom: 8 }} />
            {!isMobile && (
              <div style={{ display: "grid", gridTemplateColumns: cols, gap: 10, fontSize: 11.5, fontWeight: 700, color: MUTED, padding: "8px 0", borderBottom: `1px solid ${BORDER}` }}>
                <span>College</span><span>Plan</span><span>Seats</span><span>Ends</span><span>Paid / billed</span><span>Status</span>
              </div>
            )}
            {rows.map((l) => (
              <div key={l.id} onClick={() => setOpen(l.id)} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr auto" : cols, gap: 10, padding: "11px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, cursor: "pointer", alignItems: "center" }}>
                <span style={{ fontWeight: 600, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {l.name}
                  <div style={{ fontSize: 11.5, color: MUTED, fontWeight: 400 }}>
                    {isMobile ? `${PLAN_LABELS[l.planId]} · ${num(l.used)}/${num(l.seats)} seats · ends ${fmtDate(l.expiresAt - 1000, true)}` : `${l.city ? `${l.city} · ` : ""}code ${prettyCode(l.code)}`}
                  </div>
                </span>
                {!isMobile && <span><Pill tone={PLAN_TONE[l.planId]}>{PLAN_LABELS[l.planId]}</Pill></span>}
                {!isMobile && <span>{num(l.used)} / {num(l.seats)}</span>}
                {!isMobile && <span style={{ color: MUTED }}>{fmtDate(l.expiresAt - 1000, true)}</span>}
                {!isMobile && <span style={{ color: l.balance > 0 ? TEXT : MUTED }}>{inr(l.paid)} / {inr(l.due)}</span>}
                <span><Pill tone={STATE_TONE[l.state]}>{STATE_LABEL[l.state]}</Pill></span>
              </div>
            ))}
            {!rows.length && <Empty>{all.length ? "No college plans match." : "No college plans yet. Click “New college plan” to create one and get its code."}</Empty>}
          </div>
          <div style={{ ...sectionTitle, marginTop: 18, color: MUTED, fontWeight: 500, fontSize: 12.5 }}>
            How it works: create a plan for the college → share the code or the "Message for students" → each student signs in on {STUDENT_APP} and enters the code under Settings → Subscription &amp; Billing. Record the college's payments here. Pausing a plan moves its students back to their own plan until you resume it.
          </div>
        </div>
      )}
      {creating && <LicenseForm onClose={() => setCreating(false)} onSaved={(r) => { setCreating(false); reload(); setOpen(r.id); }} />}
      {open && <LicenseDetail id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}
