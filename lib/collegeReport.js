// Principal / admin reports for the staff portal: classes side by side and what each teacher
// has been doing. Pure helpers (no Firestore) so `npm test` covers them.
import { summarizeGroup, toCsv } from "./collegeStats.js";
import { pct } from "./homework.js";

const DAY_MS = 86400000;
export const REPORT_DAYS = 30;

// Roles that see and run the whole college. The admin also owns it (plan, deleting classes,
// staff roles); the principal can do everything else.
export const LEAD_ROLES = ["admin", "principal"];
export const STAFF_ROLES = ["admin", "principal", "teacher"];
export const isLead = (role) => LEAD_ROLES.includes(role);
export const isStaff = (role) => STAFF_ROLES.includes(role);
export const ROLE_LABELS = { admin: "College admin", principal: "Principal", teacher: "Teacher", student: "Student" };

// One row per class. homework: homeworkSummary() rows (with submitted counts).
export function classReport(classes, students, homework = [], now = Date.now()) {
  const since = now - REPORT_DAYS * DAY_MS;
  return classes.map((c) => {
    const group = students.filter((s) => s.classId === c.id);
    const g = summarizeGroup(group);
    const hw = homework.filter((h) => h.classId === c.id && h.createdAt >= since);
    const expected = hw.length * group.length;
    const submitted = hw.reduce((n, h) => n + Math.min(h.submitted || 0, group.length), 0);
    return {
      classId: c.id,
      name: c.name,
      exam: c.exam,
      teacherName: c.teacherName || "",
      students: g.students,
      active7d: g.active7d,
      activePct: pct(g.active7d, g.students),
      avgScorePct: g.avgScorePct,
      tests: g.tests,
      doubts: g.doubts,
      studyHours: Math.round(g.studyMinutes / 6) / 10,
      needsAttention: g.needsAttention.length,
      homeworkSet: hw.length,
      homeworkDonePct: pct(submitted, expected),
    };
  });
}

export function classReportCsv(rows) {
  return toCsv(
    ["Class", "Exam", "Teacher", "Students", "Active this week", "Active %", "Avg test score %", "Tests", "Doubts", "Study hours", "Need attention", `Homework set (${REPORT_DAYS} days)`, "Homework done %"],
    rows.map((r) => [r.name, r.exam, r.teacherName, r.students, r.active7d, r.activePct ?? "", r.avgScorePct ?? "", r.tests, r.doubts, r.studyHours, r.needsAttention, r.homeworkSet, r.homeworkDonePct ?? ""]),
  );
}

// One row per staff member. lastSeen: { uid: ms }. battles: classroom battles ({ host, createdAt }).
export function teacherActivity(staff, { classes = [], students = [], announcements = [], battles = [], homework = [], lastSeen = {} }, now = Date.now()) {
  const since = now - REPORT_DAYS * DAY_MS;
  return staff.map((m) => {
    const own = classes.filter((c) => c.teacherUid === m.uid);
    const ownIds = new Set(own.map((c) => c.id));
    return {
      uid: m.uid,
      name: m.name || "Staff",
      email: m.email || null,
      role: m.role,
      lastSeenAt: lastSeen[m.uid] || null,
      classes: own.map((c) => c.name),
      students: students.filter((s) => ownIds.has(s.classId)).length,
      announcements: announcements.filter((a) => a.authorUid === m.uid && a.ts >= since).length,
      battles: battles.filter((b) => b.host === m.uid && b.createdAt >= since).length,
      homework: homework.filter((h) => h.createdBy === m.uid && h.createdAt >= since).length,
    };
  });
}

export function teacherActivityCsv(rows) {
  const day = (ts) => (ts ? new Date(ts).toISOString().slice(0, 10) : "never");
  return toCsv(
    ["Name", "Role", "Email", "Last seen", "Classes", "Students", `Announcements (${REPORT_DAYS} days)`, "Class battles", "Homework set"],
    rows.map((r) => [r.name, ROLE_LABELS[r.role] || r.role, r.email || "", day(r.lastSeenAt), r.classes.join("; "), r.students, r.announcements, r.battles, r.homework]),
  );
}
