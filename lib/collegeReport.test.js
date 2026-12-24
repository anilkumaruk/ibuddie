// Tests for the principal reports (lib/collegeReport.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isLead, isStaff, classReport, classReportCsv, teacherActivity, teacherActivityCsv } from "./collegeReport.js";
import { summarizeStudent } from "./collegeStats.js";

const NOW = Date.parse("2026-12-23T06:00:00Z");
const DAY = 86400000;

test("roles: admin and principal lead the college; students aren't staff", () => {
  assert.equal(isLead("admin"), true);
  assert.equal(isLead("principal"), true);
  assert.equal(isLead("teacher"), false);
  assert.equal(isStaff("teacher"), true);
  assert.equal(isStaff("student"), false);
});

const student = (uid, classId, extra = {}, seenDaysAgo = 1) =>
  summarizeStudent({ uid, name: uid, classId }, { totalTestsCompleted: 2, totalStudyMinutes: 90, ...extra }, [{ subject: "Physics", score: 6, total: 10, ts: NOW - DAY }], NOW, seenDaysAgo === null ? null : NOW - seenDaysAgo * DAY);

test("classReport compares classes, including homework completion", () => {
  const classes = [{ id: "a", name: "A", exam: "NEET", teacherName: "Meena" }, { id: "b", name: "B", exam: "JEE" }];
  const students = [student("s1", "a"), student("s2", "a", {}, null), student("s3", "b")];
  const homework = [
    { classId: "a", createdAt: NOW - DAY, submitted: 1 },
    { classId: "a", createdAt: NOW - 2 * DAY, submitted: 2 },
    { classId: "a", createdAt: NOW - 90 * DAY, submitted: 0 }, // too old
  ];
  const [a, b] = classReport(classes, students, homework, NOW);
  assert.equal(a.students, 2);
  assert.equal(a.active7d, 1);
  assert.equal(a.activePct, 50);
  assert.equal(a.avgScorePct, 60);
  assert.equal(a.studyHours, 3);
  assert.equal(a.needsAttention, 1);
  assert.equal(a.homeworkSet, 2);
  assert.equal(a.homeworkDonePct, 75); // 3 of 4 expected
  assert.equal(b.teacherName, "");
  assert.equal(b.homeworkDonePct, null);
  assert.match(classReportCsv([a]), /^Class,Exam,Teacher/);
});

test("teacherActivity counts the last 30 days per staff member", () => {
  const staff = [{ uid: "t1", name: "Meena", role: "teacher", email: "m@x.in" }, { uid: "p1", name: "Ravi", role: "principal" }];
  const rows = teacherActivity(staff, {
    classes: [{ id: "a", name: "A", teacherUid: "t1" }],
    students: [{ classId: "a" }, { classId: "a" }, { classId: "b" }],
    announcements: [{ authorUid: "t1", ts: NOW - DAY }, { authorUid: "t1", ts: NOW - 40 * DAY }, { authorUid: "p1", ts: NOW }],
    battles: [{ host: "t1", createdAt: NOW - 3 * DAY }],
    homework: [{ createdBy: "t1", createdAt: NOW - DAY }],
    lastSeen: { t1: NOW - DAY },
  }, NOW);
  assert.deepEqual(rows[0], { uid: "t1", name: "Meena", email: "m@x.in", role: "teacher", lastSeenAt: NOW - DAY, classes: ["A"], students: 2, announcements: 1, battles: 1, homework: 1 });
  assert.equal(rows[1].lastSeenAt, null);
  assert.equal(rows[1].announcements, 1);
  const csv = teacherActivityCsv(rows);
  assert.match(csv, /Meena,Teacher,m@x.in,2026-12-22,A,2,1,1,1/);
  assert.match(csv, /Ravi,Principal,,never/);
});
