import test from "node:test";
import assert from "node:assert/strict";
import {
  istParts, cleanFocusHours, scheduledWindow, describeHours, checkAwayEvent, summarizeSession,
  AWAY_REASON_AFTER_MS, BEAT_EVERY_MS, fmtDuration, shiftDay,
} from "./focus.js";

// 2026-12-21 is a Monday. 18:30 IST = 13:00 UTC.
const MON_1830_IST = Date.UTC(2026, 11, 21, 13, 0);
const MIN = 60000;

test("IST date, weekday and minutes", () => {
  assert.deepEqual(istParts(MON_1830_IST), { day: "2026-12-21", dow: 1, minutes: 18 * 60 + 30 });
  // 23:00 UTC Sunday is already Monday 04:30 in India
  assert.equal(istParts(Date.UTC(2026, 11, 20, 23, 0)).day, "2026-12-21");
  assert.equal(shiftDay("2026-12-01", -1), "2026-11-30");
});

test("teacher study hours are checked", () => {
  assert.deepEqual(cleanFocusHours({ days: [6, 1, 1, "2"], start: "18:00", end: "20:00" }), { days: [1, 2, 6], start: "18:00", end: "20:00" });
  assert.equal(cleanFocusHours(null), null);
  assert.throws(() => cleanFocusHours({ days: [], start: "18:00", end: "20:00" }), /day/);
  assert.throws(() => cleanFocusHours({ days: [1], start: "20:00", end: "18:00" }), /after/);
  assert.throws(() => cleanFocusHours({ days: [1], start: "06:00", end: "13:00" }), /6 hours/);
  assert.throws(() => cleanFocusHours({ days: [1], start: "6pm", end: "20:00" }), /time/);
  assert.equal(describeHours({ days: [1, 2, 3, 4, 5, 6], start: "18:00", end: "20:00" }), "Mon–Sat, 6:00 pm – 8:00 pm");
  assert.equal(describeHours({ days: [0, 3], start: "06:30", end: "08:00" }), "Sun, Wed, 6:30 am – 8:00 am");
});

test("the study-hours window is found in India time", () => {
  const hours = { days: [1, 2, 3, 4, 5, 6], start: "18:00", end: "20:00" };
  const w = scheduledWindow(hours, MON_1830_IST);
  assert.equal(w.start, MON_1830_IST - 30 * MIN);
  assert.equal(w.end, MON_1830_IST + 90 * MIN);
  assert.equal(w.key, "2026-12-21_1800");
  assert.equal(scheduledWindow(hours, MON_1830_IST + 2 * 60 * MIN), null); // 20:30
  assert.equal(scheduledWindow(hours, MON_1830_IST - 24 * 60 * MIN), null); // Sunday
  assert.equal(scheduledWindow(null, MON_1830_IST), null);
});

test("away reports from the phone are kept inside the session", () => {
  const s = { startedAt: 1000, plannedEnd: 1000 + 60 * MIN, endedAt: null };
  const now = 1000 + 30 * MIN;
  // a short glance needs no reason
  assert.deepEqual(checkAwayEvent(s, { leftAt: 2000, backAt: 12000, reason: "ignored" }, now), { leftAt: 2000, backAt: 12000, ms: 10000, reason: "" });
  // a long break needs one
  assert.throws(() => checkAwayEvent(s, { leftAt: 2000, backAt: 2000 + AWAY_REASON_AFTER_MS + 1 }, now), /why/);
  const e = checkAwayEvent(s, { leftAt: 2000, backAt: 2000 + 5 * MIN, reason: "  Mom called   me " }, now);
  assert.equal(e.reason, "Mom called me");
  // times before the start or after now are clipped; the future is refused
  assert.equal(checkAwayEvent(s, { leftAt: 0, backAt: 1500 }, now).leftAt, 1000);
  assert.throws(() => checkAwayEvent(s, { leftAt: 2000, backAt: now + 5 * MIN }, now), /Bad/);
  assert.equal(checkAwayEvent(s, { leftAt: 5000, backAt: 4000 }, now), null);
});

test("teacher summary: focusing, done, ended early, app closed", () => {
  const base = { id: "x", uid: "u", kind: "scheduled", day: "2026-12-21", startedAt: 0, plannedEnd: 60 * MIN, awayCount: 2, awayMs: 5 * MIN, events: [] };
  const live = summarizeSession({ ...base, lastBeat: 29 * MIN }, 30 * MIN);
  assert.equal(live.status, "focusing");
  assert.equal(live.focusMs, 25 * MIN);
  assert.equal(live.awayCount, 2);

  const done = summarizeSession({ ...base, lastBeat: 59 * MIN }, 90 * MIN);
  assert.equal(done.status, "done");
  assert.equal(done.focusMs, 55 * MIN);

  const early = summarizeSession({ ...base, endedAt: 20 * MIN, endReason: "Unwell" }, 90 * MIN);
  assert.equal(early.status, "ended-early");
  assert.equal(early.endReason, "Unwell");

  // last ping at 10 min, never came back
  const closed = summarizeSession({ ...base, lastBeat: 10 * MIN }, 90 * MIN);
  assert.equal(closed.status, "closed");
  assert.equal(closed.appClosed, true);
  assert.equal(closed.awayCount, 3);
  assert.equal(closed.awayMs, 5 * MIN + 50 * MIN);
  // a ping just under the limit is still "focusing"
  assert.equal(summarizeSession({ ...base, lastBeat: 30 * MIN - BEAT_EVERY_MS * 2 }, 30 * MIN).appClosed, false);
});

test("durations read naturally", () => {
  assert.equal(fmtDuration(20000), "20s");
  assert.equal(fmtDuration(25 * MIN), "25 min");
  assert.equal(fmtDuration(125 * MIN), "2h 05m");
});
