import { useCallback, useEffect, useState } from "react";
import { Target, ChevronLeft, ChevronRight, RefreshCw, Loader2, Clock, Pencil } from "lucide-react";
import { callCollege } from "../collegeApi.js";
import { TEXT, MUTED, BORDER, PAPER, GREEN, RED, GOLD, INK, panel, input, sectionTitle } from "./theme.js";
import { Button, ErrorNote } from "./ui.jsx";
import { DAY_NAMES, describeHours, fmtDuration, todayIST, shiftDay } from "../../lib/focus.js";

// Focus mode on a class page in the staff portal: the teacher sets study hours and reads a
// day's report — who studied, how often and how long they left iBuddie, and why.

const STATUS = {
  focusing: { text: "Focusing now", color: GREEN },
  done: { text: "Completed", color: GREEN },
  "ended-early": { text: "Stopped early", color: GOLD },
  closed: { text: "Closed the app", color: RED },
};
const timeOf = (ms) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const dayLabel = (day) => (day === todayIST() ? "Today" : day === shiftDay(todayIST(), -1) ? "Yesterday" : new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }));

function HoursEditor({ cls, onSaved }) {
  const current = cls.focusHours;
  const [days, setDays] = useState(current?.days || [1, 2, 3, 4, 5, 6]);
  const [start, setStart] = useState(current?.start || "18:00");
  const [end, setEnd] = useState(current?.end || "20:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(hours) {
    setBusy(true); setError("");
    try {
      await callCollege("updateClass", { classId: cls.id, focusHours: hours });
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const toggle = (d) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort()));
  return (
    <div style={{ background: PAPER, borderRadius: 12, padding: 14, marginBottom: 12 }}>
      <ErrorNote>{error}</ErrorNote>
      <div style={{ fontSize: 12, fontWeight: 600, color: TEXT, marginBottom: 6 }}>Days</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
        {DAY_NAMES.map((n, d) => (
          <button key={n} type="button" onClick={() => toggle(d)} style={{ padding: "6px 10px", borderRadius: 999, border: `1px solid ${days.includes(d) ? INK : BORDER}`, background: days.includes(d) ? INK : "#fff", color: days.includes(d) ? "#fff" : TEXT, fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>{n}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: TEXT }}>From<br /><input type="time" value={start} onChange={(e) => setStart(e.target.value)} style={{ ...input, width: 130, marginTop: 4 }} /></label>
        <label style={{ fontSize: 12, fontWeight: 600, color: TEXT }}>To<br /><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} style={{ ...input, width: 130, marginTop: 4 }} /></label>
        <Button disabled={busy} onClick={() => save({ days, start, end })}>{busy ? <Loader2 size={14} className="spin" /> : null} Save study hours</Button>
        {current && <Button variant="ghost" disabled={busy} onClick={() => save(null)}>Turn off</Button>}
      </div>
      <div style={{ fontSize: 11.5, color: MUTED, marginTop: 8 }}>India time. During these hours focus mode starts by itself when a student opens iBuddie. Students can also start their own sessions.</div>
    </div>
  );
}

function StudentRow({ s }) {
  const [open, setOpen] = useState(false);
  const total = s.sessions.reduce((a, x) => ({ focus: a.focus + x.focusMs, away: a.away + x.awayMs, count: a.count + x.awayCount }), { focus: 0, away: 0, count: 0 });
  const last = s.sessions[s.sessions.length - 1];
  const st = last ? STATUS[last.status] : null;
  const reasons = s.sessions.flatMap((x) => [
    ...x.events.filter((e) => e.reason).map((e) => ({ at: e.leftAt, text: `Left ${fmtDuration(e.ms)}: ${e.reason}` })),
    ...(x.endReason ? [{ at: x.endedAt, text: `Stopped early: ${x.endReason}` }] : []),
    ...(x.appClosed ? [{ at: x.plannedEnd, text: "Closed the app and didn't come back during the session" }] : []),
  ]).sort((a, b) => a.at - b.at);
  return (
    <div style={{ borderTop: `1px solid ${BORDER}`, padding: "10px 2px" }}>
      <div onClick={() => s.sessions.length && setOpen((o) => !o)} style={{ display: "flex", alignItems: "center", gap: 10, cursor: s.sessions.length ? "pointer" : "default", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 160px", minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: TEXT }}>{s.name}{s.rollNo ? <span style={{ color: MUTED, fontWeight: 500 }}> · {s.rollNo}</span> : null}</div>
          {st ? <div style={{ fontSize: 12, fontWeight: 600, color: st.color }}>{st.text}{s.sessions.length > 1 ? ` · ${s.sessions.length} sessions` : ""}</div>
            : <div style={{ fontSize: 12, color: MUTED }}>No focus session</div>}
        </div>
        {s.sessions.length > 0 && (
          <div style={{ display: "flex", gap: 14, fontSize: 12.5, color: TEXT }}>
            <span title="Time focused"><b>{fmtDuration(total.focus)}</b> <span style={{ color: MUTED }}>focused</span></span>
            <span title="Times left the app" style={{ color: total.count ? RED : TEXT }}><b>{total.count}×</b> <span style={{ color: MUTED }}>left</span></span>
            <span title="Time away"><b>{fmtDuration(total.away)}</b> <span style={{ color: MUTED }}>away</span></span>
          </div>
        )}
      </div>
      {open && (
        <div style={{ marginTop: 8, background: PAPER, borderRadius: 10, padding: "8px 12px", fontSize: 12.5, color: TEXT }}>
          {s.sessions.map((x) => (
            <div key={x.id} style={{ color: MUTED, marginBottom: 4 }}>
              <Clock size={11} style={{ verticalAlign: -1 }} /> {x.kind === "scheduled" ? "Study hours" : "Own session"} · {timeOf(x.startedAt)} – {timeOf(x.endedAt || x.plannedEnd)}
            </div>
          ))}
          {reasons.length === 0 ? <div style={{ color: MUTED }}>No reasons to show: any breaks were under 30 seconds.</div>
            : reasons.map((r, i) => <div key={i} style={{ padding: "3px 0" }}><span style={{ color: MUTED }}>{timeOf(r.at)}</span> · {r.text}</div>)}
        </div>
      )}
    </div>
  );
}

export default function FocusPanel({ cls, reload }) {
  const [day, setDay] = useState(todayIST());
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      setReport(await callCollege("focusReport", { classId: cls.id, day }));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [cls.id, day]);
  useEffect(() => { load(); }, [load]);

  const students = report?.students || [];
  const started = students.filter((s) => s.sessions.length).length;
  const leftCount = students.reduce((a, s) => a + s.sessions.reduce((b, x) => b + x.awayCount, 0), 0);

  return (
    <div style={panel}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ ...sectionTitle, marginBottom: 0, flex: 1, display: "flex", alignItems: "center", gap: 6 }}><Target size={15} /> Focus mode</div>
        <Button small variant="secondary" onClick={() => setEditing((e) => !e)}><Pencil size={12} /> Study hours</Button>
      </div>
      <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 10 }}>
        {cls.focusHours ? <>Study hours: <b style={{ color: TEXT }}>{describeHours(cls.focusHours)}</b></> : "No study hours set. Students can still start their own focus sessions."}
      </div>
      {editing && <HoursEditor cls={cls} onSaved={() => { setEditing(false); reload(); }} />}

      <div style={{ display: "flex", alignItems: "center", gap: 6, margin: "6px 0 6px" }}>
        <Button small variant="ghost" onClick={() => setDay((d) => shiftDay(d, -1))} style={{ padding: 4 }}><ChevronLeft size={16} /></Button>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: TEXT, minWidth: 92, textAlign: "center" }}>{dayLabel(day)}</div>
        <Button small variant="ghost" disabled={day >= todayIST()} onClick={() => setDay((d) => shiftDay(d, 1))} style={{ padding: 4 }}><ChevronRight size={16} /></Button>
        <div style={{ flex: 1, fontSize: 12, color: MUTED, textAlign: "right" }}>
          {report ? `${started} of ${students.length} studied · left the app ${leftCount}×` : ""}
        </div>
        <Button small variant="ghost" onClick={load} disabled={loading} style={{ padding: 4 }}>{loading ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {students.length === 0 && !loading && !error && <div style={{ fontSize: 13, color: MUTED, padding: "8px 2px" }}>No students in this class yet.</div>}
      {students.map((s) => <StudentRow key={s.uid} s={s} />)}
      <div style={{ fontSize: 11.5, color: MUTED, marginTop: 8, lineHeight: "17px" }}>
        iBuddie can't lock a phone; it records when a student leaves the app during focus mode. Breaks over 30 seconds need a reason. "Closed the app" means it stopped reporting and the student never came back before the session ended.
      </div>
    </div>
  );
}
