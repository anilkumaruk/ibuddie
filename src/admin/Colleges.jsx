import { useState } from "react";
import { Loader2, CheckCircle2, PauseCircle, PlayCircle, MessageSquare } from "lucide-react";
import { TEXT, MUTED, BORDER, panel, input, fmtDate, timeAgo, sectionTitle } from "../college/theme.js";
import { Button, ErrorNote, Modal } from "../college/ui.jsx";
import { callAdmin } from "./api.js";
import { useAdminData, PageHeader, Loading, Tabs, Pill, Empty, Row, num } from "./kit.jsx";
import { TicketThread } from "./Feedback.jsx";

// Colleges: approve new ones, pause or resume them, and look inside one (staff, classes,
// students and its support tickets). A new college starts "pending": its staff can set up
// classes, but no teacher or student can join until it's approved here.

const STATUS_TONE = { pending: "gold", approved: "green", suspended: "red" };
const STATUS_LABEL = { pending: "Waiting for approval", approved: "Approved", suspended: "Paused" };

function StatusButtons({ college, onDone }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function set(status) {
    let note = "";
    if (status === "suspended") {
      note = window.prompt(`Pause ${college.name}? Staff can still see their dashboard but can't change anything, and nobody new can join.\n\nReason (shown to the college admin):`, "");
      if (note === null) return;
    }
    setBusy(status);
    setError("");
    try {
      await callAdmin("college-status", { id: college.id, status, note });
      onDone();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  const spin = (s) => (busy === s ? <Loader2 size={13} className="spin" /> : null);
  return (
    <div>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {college.status !== "approved" && <Button small onClick={() => set("approved")} disabled={!!busy}>{spin("approved") || (college.status === "suspended" ? <PlayCircle size={13} /> : <CheckCircle2 size={13} />)}{college.status === "suspended" ? "Resume" : "Approve"}</Button>}
        {college.status !== "suspended" && <Button small variant="danger" onClick={() => set("suspended")} disabled={!!busy}>{spin("suspended") || <PauseCircle size={13} />}{college.status === "pending" ? "Reject / pause" : "Pause"}</Button>}
      </div>
    </div>
  );
}

function PeopleTable({ people, showClass }) {
  if (!people.length) return <Empty>Nobody yet.</Empty>;
  return (
    <div>
      {people.map((p) => (
        <div key={p.uid} style={{ display: "grid", gridTemplateColumns: showClass ? "minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) 90px" : "minmax(0,1.4fr) minmax(0,1.6fr) 90px", gap: 10, padding: "8px 0", borderTop: `1px solid ${BORDER}`, fontSize: 12.5, alignItems: "center" }}>
          <span style={{ color: TEXT, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name || "No name"}{p.rollNo ? <span style={{ color: MUTED, fontWeight: 400 }}> · {p.rollNo}</span> : null}</span>
          <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.email || "–"}</span>
          {showClass ? <span style={{ color: MUTED, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.className || "No class"}</span> : null}
          <span style={{ color: MUTED, textAlign: "right" }}>{showClass ? fmtDate(p.joinedAt, true) : <Pill>{p.role}</Pill>}</span>
        </div>
      ))}
    </div>
  );
}

function CollegeDetail({ id, onClose, onChanged }) {
  const { data, error, reload } = useAdminData("college-detail", { id }, [id]);
  const [tab, setTab] = useState("people");
  const [ticket, setTicket] = useState(null);
  const c = data?.college;
  return (
    <Modal title={c?.name || "College"} onClose={onClose} width={760}>
      {!data ? <Loading error={error} /> : (
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "flex-start", flexWrap: "wrap", marginBottom: 10 }}>
            <div>
              <Pill tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Pill>
              <div style={{ fontSize: 12.5, color: MUTED, marginTop: 6 }}>{c.city || "No city"} · registered {fmtDate(c.createdAt, true) || "–"}{c.teacherCode ? <> · teacher code <code>{c.teacherCode}</code></> : null}</div>
              {c.statusNote && <div style={{ fontSize: 12.5, color: TEXT, marginTop: 6 }}>Note: {c.statusNote}</div>}
            </div>
            <StatusButtons college={c} onDone={() => { reload(); onChanged(); }} />
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[
            { key: "people", label: "Staff & classes", count: data.staff.length },
            { key: "students", label: "Students", count: data.students.length },
            { key: "tickets", label: "Support", count: data.tickets.filter((t) => t.status === "open").length },
          ]} />
          {tab === "people" && (
            <div>
              <div style={sectionTitle}>Staff</div>
              <PeopleTable people={data.staff} />
              <div style={{ ...sectionTitle, marginTop: 18 }}>Classes</div>
              {data.classes.length ? data.classes.map((k) => (
                <Row key={k.id} label={`${k.name} · ${k.exam}`}>{k.teacherName || "No teacher"} · {k.students} student{k.students === 1 ? "" : "s"} · code <code>{k.joinCode}</code></Row>
              )) : <Empty>No classes yet.</Empty>}
            </div>
          )}
          {tab === "students" && <PeopleTable people={data.students} showClass />}
          {tab === "tickets" && (
            data.tickets.length ? data.tickets.map((t) => (
              <div key={t.id} onClick={() => setTicket(t)} style={{ padding: "10px 0", borderTop: `1px solid ${BORDER}`, cursor: "pointer" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                  <span style={{ fontWeight: 600, color: TEXT }}>{t.name || "Someone"} <span style={{ color: MUTED, fontWeight: 400 }}>· {t.role || t.source}</span></span>
                  <Pill tone={t.status === "open" ? "gold" : t.status === "resolved" ? "green" : "grey"}>{t.status}</Pill>
                </div>
                <div style={{ fontSize: 12.5, color: MUTED, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.message}</div>
              </div>
            )) : <Empty>No messages from this college.</Empty>
          )}
          {ticket && <Modal title="Support message" onClose={() => setTicket(null)} width={560}><TicketThread item={ticket} onDone={() => { setTicket(null); reload(); }} /></Modal>}
        </div>
      )}
    </Modal>
  );
}

export default function Colleges({ isMobile }) {
  const { data, error, busy, reload } = useAdminData("colleges");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);
  const rows = (data?.colleges || []).filter((c) => (filter === "all" || c.status === filter) && (!query || `${c.name} ${c.city}`.toLowerCase().includes(query.toLowerCase())));
  const count = (s) => (data?.colleges || []).filter((c) => c.status === s).length;

  return (
    <div>
      <PageHeader title="Colleges" subtitle={data ? `${data.colleges.length} registered · ${count("pending")} waiting for approval` : "Loading…"} busy={busy} onRefresh={reload} />
      {!data ? <Loading error={error} /> : (
        <div style={panel}>
          <Tabs value={filter} onChange={setFilter} tabs={[
            { key: "all", label: "All" }, { key: "pending", label: "Waiting", count: count("pending") },
            { key: "approved", label: "Approved" }, { key: "suspended", label: "Paused", count: count("suspended") },
          ]} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search college or city" style={{ ...input, marginBottom: 8 }} />
          {!isMobile && (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(0,2fr) minmax(0,1fr) 80px 80px 90px 150px", gap: 10, fontSize: 11.5, fontWeight: 700, color: MUTED, padding: "8px 0", borderBottom: `1px solid ${BORDER}` }}>
              <span>College</span><span>City</span><span>Students</span><span>Staff</span><span>Support</span><span>Status</span>
            </div>
          )}
          {rows.map((c) => (
            <div key={c.id} onClick={() => setOpen(c.id)} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr auto" : "minmax(0,2fr) minmax(0,1fr) 80px 80px 90px 150px", gap: 10, padding: "11px 0", borderBottom: `1px solid ${BORDER}`, fontSize: 13, cursor: "pointer", alignItems: "center" }}>
              <span style={{ fontWeight: 600, color: TEXT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {c.name}
                <div style={{ fontSize: 11.5, color: MUTED, fontWeight: 400 }}>{isMobile ? `${c.city || ""} · ${num(c.students)} students` : `registered ${timeAgo(c.createdAt) || "–"}`}</div>
              </span>
              {!isMobile && <span style={{ color: MUTED }}>{c.city || "–"}</span>}
              {!isMobile && <span>{num(c.students)}</span>}
              {!isMobile && <span>{num(c.teachers)}</span>}
              {!isMobile && <span>{c.openTickets ? <Pill tone="gold"><MessageSquare size={11} style={{ verticalAlign: -1 }} /> {c.openTickets} open</Pill> : <span style={{ color: MUTED }}>–</span>}</span>}
              <span><Pill tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Pill></span>
            </div>
          ))}
          {!rows.length && <Empty>{filter === "pending" ? "No colleges waiting for approval." : "No colleges match."}</Empty>}
        </div>
      )}
      {open && <CollegeDetail id={open} onClose={() => setOpen(null)} onChanged={reload} />}
    </div>
  );
}
