import { Download, Printer, TriangleAlert } from "lucide-react";
import { classReport, classReportCsv, teacherActivityCsv, REPORT_DAYS } from "../../lib/collegeReport.js";
import { summarizeGroup, studentsToCsv } from "../../lib/collegeStats.js";
import { TEXT, MUTED, BORDER, GREEN, GOLD, RED, panel, sectionTitle, fmtDate, timeAgo, downloadCsv } from "./theme.js";
import { Button, StatTile, RoleBadge } from "./ui.jsx";

// Staff portal → Reports (principal and college admin): every class side by side, and what
// each teacher has done in the last 30 days. Download as CSV or print / save as PDF.

const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  .ib-report, .ib-report * { visibility: visible !important; }
  .ib-report { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; }
  .ib-no-print { display: none !important; }
  .ib-report table { min-width: 0 !important; font-size: 10.5px; }
  .ib-report td, .ib-report th { padding: 5px 6px !important; }
  @page { size: A4 landscape; margin: 12mm; }
}`;

const slug = (s) => String(s || "college").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const dash = (v, suffix = "") => (v === null || v === undefined ? "—" : `${v}${suffix}`);

function pctColor(v, good = 70, ok = 40) {
  if (v === null || v === undefined) return MUTED;
  return v >= good ? GREEN : v >= ok ? GOLD : RED;
}

function Table({ columns, rows, minWidth = 760 }) {
  const th = { textAlign: "left", fontSize: 11.5, color: MUTED, fontWeight: 600, padding: "8px 10px", whiteSpace: "nowrap" };
  const td = { fontSize: 13, color: TEXT, padding: "10px", borderTop: `1px solid ${BORDER}`, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
  return (
    <div style={{ overflowX: "auto", margin: "0 -6px" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth }}>
        <thead><tr>{columns.map((c) => <th key={c.label} style={th}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key || i}>{columns.map((c) => <td key={c.label} style={{ ...td, ...(c.style ? c.style(r) : {}) }}>{c.render(r)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ReportsPage({ data, PageHeader, onOpenClass }) {
  const rows = classReport(data.classes, data.students, data.homework || []);
  const teachers = data.teachers || [];
  const all = summarizeGroup(data.students);
  const classNameById = Object.fromEntries(data.classes.map((c) => [c.id, c.name]));
  const hwDone = rows.filter((r) => r.homeworkDonePct !== null);
  const avgHw = hwDone.length ? Math.round(hwDone.reduce((a, r) => a + r.homeworkDonePct, 0) / hwDone.length) : null;
  const quietTeachers = teachers.filter((t) => t.role === "teacher" && (!t.lastSeenAt || Date.now() - t.lastSeenAt > 7 * 86400000));
  const today = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
  const base = slug(data.college.name);

  return (
    <div className="ib-report" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <style>{PRINT_CSS}</style>
      <PageHeader
        title="Reports"
        subtitle={`${data.college.name} · ${today}`}
        actions={
          <span className="ib-no-print" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button variant="secondary" onClick={() => downloadCsv(`${base}-classes.csv`, classReportCsv(rows))} disabled={!rows.length}><Download size={14} /> Classes CSV</Button>
            <Button variant="secondary" onClick={() => downloadCsv(`${base}-teachers.csv`, teacherActivityCsv(teachers))} disabled={!teachers.length}><Download size={14} /> Teachers CSV</Button>
            <Button variant="secondary" onClick={() => downloadCsv(`${base}-students.csv`, studentsToCsv(data.students, classNameById))} disabled={!data.students.length}><Download size={14} /> Students CSV</Button>
            <Button onClick={() => window.print()}><Printer size={14} /> Print / Save PDF</Button>
          </span>
        }
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
        <StatTile label="Students" value={all.students} hint={`${data.classes.length} classes · ${teachers.length} staff`} />
        <StatTile label="Active this week" value={all.students ? `${Math.round((all.active7d / all.students) * 100)}%` : "—"} hint={`${all.active7d} of ${all.students} opened iBuddie`} />
        <StatTile label="Average test score" value={dash(all.avgScorePct, "%")} hint="Each student's last 10 tests" />
        <StatTile label="Homework done" value={dash(avgHw, "%")} hint={`Average across classes, ${REPORT_DAYS} days`} />
        <StatTile label="Need attention" value={all.needsAttention.length} hint="Inactive 7+ days or low scores" />
      </div>

      <div style={panel}>
        <div style={sectionTitle}>Classes compared</div>
        {rows.length === 0 ? <div style={{ fontSize: 13, color: MUTED }}>No classes yet.</div> : (
          <Table
            minWidth={980}
            rows={rows.map((r) => ({ ...r, key: r.classId }))}
            columns={[
              { label: "Class", render: (r) => <button onClick={() => onOpenClass(r.classId)} style={{ border: "none", background: "none", padding: 0, font: "inherit", fontWeight: 700, color: TEXT, cursor: "pointer", textAlign: "left" }}>{r.name}</button> },
              { label: "Teacher", render: (r) => r.teacherName || <span style={{ color: GOLD }}>None</span> },
              { label: "Students", render: (r) => r.students },
              { label: "Active (7 days)", render: (r) => `${r.active7d}${r.activePct === null ? "" : ` · ${r.activePct}%`}`, style: (r) => ({ color: pctColor(r.activePct) }) },
              { label: "Avg score", render: (r) => dash(r.avgScorePct, "%"), style: (r) => ({ color: pctColor(r.avgScorePct, 60, 40) }) },
              { label: "Tests", render: (r) => r.tests },
              { label: "Doubts", render: (r) => r.doubts },
              { label: "Study hrs", render: (r) => r.studyHours },
              { label: "Need attention", render: (r) => (r.needsAttention ? <span style={{ color: GOLD, display: "inline-flex", gap: 4, alignItems: "center" }}><TriangleAlert size={12} />{r.needsAttention}</span> : 0) },
              { label: "Homework", render: (r) => (r.homeworkSet ? `${r.homeworkSet} set · ${dash(r.homeworkDonePct, "% done")}` : "None"), style: (r) => ({ color: r.homeworkSet ? pctColor(r.homeworkDonePct) : MUTED }) },
            ]}
          />
        )}
        <div style={{ fontSize: 11.5, color: MUTED, marginTop: 10 }}>Active = opened iBuddie in the last 7 days. Avg score = mock tests in the app. Homework = last {REPORT_DAYS} days.</div>
      </div>

      <div style={panel}>
        <div style={sectionTitle}>Teacher activity (last {REPORT_DAYS} days)</div>
        {quietTeachers.length > 0 && (
          <div style={{ fontSize: 12.5, color: GOLD, marginBottom: 10, display: "flex", gap: 6, alignItems: "center" }}>
            <TriangleAlert size={13} /> {quietTeachers.map((t) => t.name).join(", ")} {quietTeachers.length === 1 ? "hasn't" : "haven't"} opened the staff portal in a week.
          </div>
        )}
        {teachers.length === 0 ? <div style={{ fontSize: 13, color: MUTED }}>No staff yet.</div> : (
          <Table
            minWidth={860}
            rows={teachers.map((t) => ({ ...t, key: t.uid }))}
            columns={[
              { label: "Name", render: (t) => <span style={{ fontWeight: 700 }}>{t.name} <RoleBadge role={t.role} style={{ marginLeft: 4 }} /></span> },
              { label: "Last seen", render: (t) => (t.lastSeenAt ? timeAgo(t.lastSeenAt) : "Never"), style: (t) => ({ color: !t.lastSeenAt || Date.now() - t.lastSeenAt > 7 * 86400000 ? GOLD : TEXT }) },
              { label: "Classes", render: (t) => (t.classes.length ? t.classes.join(", ") : <span style={{ color: MUTED }}>None</span>), style: () => ({ whiteSpace: "normal", maxWidth: 240 }) },
              { label: "Students", render: (t) => t.students },
              { label: "Homework set", render: (t) => t.homework },
              { label: "Class battles", render: (t) => t.battles },
              { label: "Announcements", render: (t) => t.announcements },
            ]}
          />
        )}
        <div style={{ fontSize: 11.5, color: MUTED, marginTop: 10 }}>Last seen = last time they had the staff portal or app open. Printed {fmtDate(Date.now(), true)}.</div>
      </div>
    </div>
  );
}
