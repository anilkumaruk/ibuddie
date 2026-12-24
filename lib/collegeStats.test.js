// Tests for the dashboard aggregation helpers (lib/collegeStats.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateCode, normalizeCode, normalizePhone, normalizeEmail, parseRoster, studentsToCsv, daysSince, summarizeStudent, summarizeGroup,
  dailyTrend, testsSince, subjectBreakdown, activityFeed,
} from "./collegeStats.js";

const NOW = Date.parse("2026-10-13T10:00:00Z");

test("generateCode uses only unambiguous characters", () => {
  const code = generateCode(200);
  assert.equal(code.length, 200);
  assert.match(code, /^[A-HJKMNP-Z2-9]+$/);
});

test("normalizeCode uppercases and strips separators", () => {
  assert.equal(normalizeCode(" ab-c 2x9 "), "ABC2X9");
  assert.equal(normalizeCode(undefined), "");
});

test("daysSince handles today, past and missing dates", () => {
  assert.equal(daysSince("2026-10-13", NOW), 0);
  assert.equal(daysSince("2026-10-03", NOW), 10);
  assert.equal(daysSince(null, NOW), null);
  assert.equal(daysSince("garbage", NOW), null);
});

test("summarizeStudent computes weighted average, weak topics and status", () => {
  const s = summarizeStudent(
    { uid: "u1", name: "Asha", classId: "c1" },
    { xp: 340, streak: { current: 4, lastActiveDate: "2026-10-12" }, totalDoubtsAsked: 12, totalTestsCompleted: 3, totalStudyMinutes: 90 },
    [
      { subject: "Physics", score: 1, total: 5, wrongTopics: ["Optics", "Current Electricity"], ts: 3 },
      { subject: "Physics", score: 2, total: 10, wrongTopics: ["Optics"], ts: 2 },
      { subject: "Chemistry", score: 0, total: 0, wrongTopics: ["ignored"], ts: 1 },
    ],
    NOW,
  );
  assert.equal(s.avgScorePct, 20); // 3 / 15, not mean of 20% and 20%
  assert.equal(s.status, "struggling");
  assert.deepEqual(s.weakTopics[0], { topic: "Optics", count: 2 });
  assert.equal(s.recentTests.length, 2);
  assert.deepEqual(s.subjects, [{ subject: "Physics", tests: 2, avgScorePct: 20 }]);
  assert.equal(s.daysInactive, 1);
});

test("summarizeStudent marks never-active students inactive", () => {
  const s = summarizeStudent({ uid: "u2" }, undefined, [], NOW);
  assert.equal(s.status, "inactive");
  assert.equal(s.avgScorePct, null);
  assert.equal(s.name, "Student");
});

test("summarizeGroup aggregates and ranks attention list", () => {
  const a = summarizeStudent({ uid: "a" }, { streak: { lastActiveDate: "2026-10-13" }, totalDoubtsAsked: 5 },
    [{ subject: "Physics", score: 9, total: 10, wrongTopics: ["Optics"] }], NOW);
  const b = summarizeStudent({ uid: "b" }, { streak: { lastActiveDate: "2026-09-01" }, totalDoubtsAsked: 1 },
    [{ subject: "Physics", score: 3, total: 10, wrongTopics: ["Optics", "Waves"] }], NOW);
  const c = summarizeStudent({ uid: "c" }, { streak: { lastActiveDate: "2026-10-10" } },
    [{ score: 1, total: 10 }, { score: 2, total: 10 }], NOW);

  const g = summarizeGroup([a, b, c]);
  assert.equal(g.students, 3);
  assert.equal(g.active7d, 2);
  assert.equal(g.doubts, 6);
  assert.equal(g.avgScorePct, Math.round((90 + 30 + 15) / 3));
  assert.deepEqual(g.weakTopics[0], { topic: "Optics", count: 2 });
  assert.deepEqual(g.scoreBands.map((x) => x.count), [2, 0, 0, 1]);
  assert.deepEqual(g.needsAttention.map((x) => x.uid), ["c", "b"]);
});

test("normalizePhone accepts common Indian formats and rejects junk", () => {
  assert.equal(normalizePhone("98765 43210"), "+919876543210");
  assert.equal(normalizePhone("+91-98765-43210"), "+919876543210");
  assert.equal(normalizePhone("09876543210"), "+919876543210");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone("1234567890"), null); // Indian mobiles start 6-9
});

test("normalizeEmail lowercases and validates", () => {
  assert.equal(normalizeEmail("  Asha@Example.COM "), "asha@example.com");
  assert.equal(normalizeEmail("not-an-email"), null);
});

test("parseRoster handles commas, tabs, any column order, duplicates and bad lines", () => {
  const { rows, errors } = parseRoster(
    "Asha Rao, 9876543210, 12\n" +
    "bharath@example.com\tBharath K\t13\n" +
    "\n" +
    "Chaitra, 98765 43210\n" +
    "Darshan, no contact here"
  );
  assert.deepEqual(rows, [
    { name: "Asha Rao", phone: "+919876543210", email: null, rollNo: "12" },
    { name: "Bharath K", phone: null, email: "bharath@example.com", rollNo: "13" },
  ]);
  assert.deepEqual(errors.map((e) => [e.line, e.reason]), [
    [4, "Duplicate of an earlier line"],
    [5, "No valid 10-digit mobile number or email"],
  ]);
});

test("studentsToCsv escapes commas and quotes", () => {
  const s = summarizeStudent({ uid: "u", name: 'Rao, "Asha"', classId: "c1", rollNo: "7" }, {}, [], NOW);
  const csv = studentsToCsv([s], { c1: "Sec A" }).split("\n");
  assert.equal(csv.length, 2);
  assert.ok(csv[1].startsWith('"Rao, ""Asha""",7,Sec A,'));
});

const DAY = 86400000;
const withTests = (uid, tests, extra = {}) =>
  summarizeStudent({ uid, name: uid.toUpperCase(), classId: "c1", ...extra }, { streak: { lastActiveDate: "2026-10-13" } }, tests, NOW);

test("dailyTrend buckets recent tests by day, oldest first, with gaps as null", () => {
  const a = withTests("a", [
    { subject: "Physics", score: 8, total: 10, ts: NOW },
    { subject: "Physics", score: 4, total: 10, ts: NOW - 2 * DAY },
    { subject: "Physics", score: 9, total: 10, ts: NOW - 30 * DAY }, // outside a 7-day window
  ]);
  const b = withTests("b", [{ subject: "Chemistry", score: 6, total: 10, ts: NOW }]);
  const trend = dailyTrend([a, b], 7, NOW);
  assert.equal(trend.length, 7);
  assert.equal(trend[6].date, "2026-10-13");
  assert.deepEqual(trend[6], { date: "2026-10-13", tests: 2, avgScorePct: 70 });
  assert.deepEqual(trend[4], { date: "2026-10-11", tests: 1, avgScorePct: 40 });
  assert.equal(trend[5].avgScorePct, null);
  assert.equal(testsSince([a, b], NOW - 7 * DAY), 3);
});

test("subjectBreakdown weights by questions across students", () => {
  const a = withTests("a", [{ subject: "Physics", score: 1, total: 5, ts: NOW }]);
  const b = withTests("b", [{ subject: "Physics", score: 9, total: 10, ts: NOW }, { subject: "Biology", score: 3, total: 4, ts: NOW }]);
  assert.deepEqual(subjectBreakdown([a, b]), { Physics: { tests: 2, avgScorePct: 67 }, Biology: { tests: 1, avgScorePct: 75 } });
});

test("activityFeed merges events newest first and respects the limit", () => {
  const a = withTests("a", [{ subject: "Physics", score: 7, total: 10, ts: NOW - DAY }], { joinedAt: NOW - 3 * DAY });
  const feed = activityFeed({
    students: [a],
    announcements: [{ title: "Test Friday", authorName: "Meena", ts: NOW, classId: "c1" }],
    invites: [{ name: "Kiran", classId: "c1", createdAt: NOW - 2 * DAY }],
  }, 3);
  assert.deepEqual(feed.map((e) => e.type), ["announcement", "test", "invite"]);
  assert.equal(feed[1].score, 7);
});

test("parseRoster skips a spreadsheet header row and strips quotes", () => {
  const { rows, errors } = parseRoster('Name,Phone,Roll no\n"Asha Rao","9876543210","12"\nNo contact here');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { name: "Asha Rao", phone: "+919876543210", email: null, rollNo: "12" });
  assert.equal(errors.length, 1); // the bad line after real rows is still reported
  assert.equal(errors[0].line, 3);
});

test("csvCell quotes commas and defuses spreadsheet formulas", async () => {
  const { csvCell, toCsv } = await import("./collegeStats.js");
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("-12"), "-12"); // plain negative numbers stay numbers
  assert.equal(csvCell(null), "");
  assert.equal(toCsv(["A", "B"], [[1, "x"]]), "A,B\n1,x");
});

test("summarizeStudent counts opening the app as activity", () => {
  const member = { uid: "u1", name: "Asha" };
  const never = summarizeStudent(member, {}, [], NOW);
  assert.equal(never.daysInactive, null);
  assert.equal(never.status, "inactive");
  const seen = summarizeStudent(member, {}, [], NOW, NOW - 2 * 86400000);
  assert.equal(seen.lastActiveDate, "2026-10-11");
  assert.equal(seen.daysInactive, 2);
  assert.equal(seen.status, "ok");
  // A later streak date still wins over an older sign-in.
  const both = summarizeStudent(member, { streak: { lastActiveDate: "2026-10-13" } }, [], NOW, NOW - 5 * 86400000);
  assert.equal(both.lastActiveDate, "2026-10-13");
});
