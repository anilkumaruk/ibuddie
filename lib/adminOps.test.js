import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAY, istDateKey, istMonthKey, lastDateKeys, csvCell, toCsv, grantPro, revokePro, collegeStatus, collegeBlockReason,
  videoStatRows, videoStatTotals, mergePrices, cleanAlerts, costUsd, summarizeUsage, cleanNotice, liveNotices,
  noticesForExam, cleanFeedback, feedbackAllowance, FEEDBACK_PER_DAY, trickProblems, cleanTrick, mergeTricks,
  monthlyIncome, summarizeSubscriptions, usageModel,
} from "./adminOps.js";
import { TRICKS } from "../src/data/tricksBank.js";

test("IST date keys roll over at Indian midnight, not UTC", () => {
  // 2026-03-31 19:00 UTC = 2026-04-01 00:30 IST
  const t = Date.UTC(2026, 2, 31, 19, 0);
  assert.equal(istDateKey(t), "2026-04-01");
  assert.equal(istMonthKey(t), "2026-04");
  assert.equal(istDateKey(Date.UTC(2026, 2, 31, 18, 0)), "2026-03-31");
  const keys = lastDateKeys(3, t);
  assert.deepEqual(keys, ["2026-03-30", "2026-03-31", "2026-04-01"]);
});

test("CSV quotes cells and defuses formulas", () => {
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
  assert.equal(csvCell("+91 98765"), `"'+91 98765"`);
  assert.equal(csvCell(null), '""');
  const csv = toCsv([{ a: 1, b: "x" }], [{ label: "A", key: "a" }, { label: "B", value: (r) => r.b.toUpperCase() }]);
  assert.equal(csv, '"A","B"\r\n"1","X"');
});

test("grantPro extends from the current expiry while active, else from now", () => {
  const now = 1_000 * DAY;
  const fresh = grantPro(null, 30, "a@x", now);
  assert.equal(fresh.active, true);
  assert.equal(fresh.expiresAt, now + 30 * DAY);
  assert.equal(fresh.status, "admin_grant");
  const paid = { active: true, expiresAt: now + 10 * DAY, subscriptionId: "sub_1", status: "active" };
  const ext = grantPro(paid, 7, "a@x", now);
  assert.equal(ext.expiresAt, now + 17 * DAY);
  assert.equal(ext.subscriptionId, "sub_1");
  assert.equal(ext.status, "active");
  const lapsed = grantPro({ active: true, expiresAt: now - DAY }, 5, "a@x", now);
  assert.equal(lapsed.expiresAt, now + 5 * DAY);
  assert.throws(() => grantPro(null, 0, "a"), /days/);
  assert.throws(() => grantPro(null, 400, "a"), /days/);
  assert.deepEqual({ ...revokePro(paid, "a", now), grantedAt: 0 }, { active: false, expiresAt: 0, subscriptionId: "sub_1", status: "admin_revoked", grantedBy: "a", grantedAt: 0 });
});

test("college approval states", () => {
  assert.equal(collegeStatus({}), "approved"); // created before approvals existed
  assert.equal(collegeStatus({ status: "pending" }), "pending");
  assert.equal(collegeStatus({ status: "weird" }), "approved");
  assert.equal(collegeBlockReason({}), null);
  assert.match(collegeBlockReason({ status: "pending" }), /waiting/);
  assert.equal(collegeBlockReason({ status: "pending" }, true), null); // staff can set up
  assert.match(collegeBlockReason({ status: "suspended" }, true), /paused/);
});

test("video stats: completion rate per lesson, unwatched lessons included", () => {
  const lessons = [{ code: "PHY1-01.01", subject: "Physics", durationSec: 300 }, { code: "PHY1-01.02", subject: "Physics" }];
  const rows = videoStatRows({ Physics: { "PHY1-01.01": { start: 10, half: 6, complete: 4, lastAt: 5 } } }, lessons);
  assert.equal(rows[0].code, "PHY1-01.01");
  assert.equal(rows[0].completionRate, 0.4);
  assert.equal(rows[0].halfRate, 0.6);
  assert.equal(rows[1].views, 0);
  assert.equal(rows[1].completionRate, null);
  // completions can't exceed starts even if counters drift
  assert.equal(videoStatRows({ P: { X: { start: 1, complete: 3 } } }, [])[0].completionRate, 1);
  assert.deepEqual(videoStatTotals(rows), { views: 10, completed: 4, completionRate: 0.4, watched: 1 });
});

test("AI cost math and alerts", () => {
  const prices = mergePrices({ haiku: { in: 2, out: "bad" } });
  assert.equal(prices.haiku.in, 2);
  assert.equal(prices.haiku.out, 0.5); // invalid → default (Haiku 5.5)
  assert.equal(usageModel("nope"), "gemini");
  assert.equal(costUsd({ sonnet: { in: 1e6, out: 1e6 } }, prices), 12);
  assert.deepEqual(cleanAlerts({ dailyUsd: "3.456", monthlyUsd: -1 }), { dailyUsd: 3.46, monthlyUsd: 100 });
  const now = Date.UTC(2026, 11, 6, 6);
  const keys = lastDateKeys(3, now);
  const docs = { [keys[2]]: { questions: 40, guests: 3, models: { haiku: { q: 40, in: 2e6, out: 1e6 } } } };
  const s = summarizeUsage(docs, keys, mergePrices({}), { dailyUsd: 0.5, monthlyUsd: 100 }, now);
  assert.equal(s.today.questions, 40);
  assert.equal(s.today.usd, 0.7); // 2M in × $0.10 + 1M out × $0.50
  assert.equal(s.days.length, 3);
  assert.equal(s.days[2].byModel.haiku.usd, 0.7);
  assert.deepEqual(s.alerts.map((a) => a.kind), ["daily"]);
});

test("notices: validation and what's live", () => {
  assert.throws(() => cleanNotice({ title: "x" }), /title/);
  assert.throws(() => cleanNotice({ title: "Exam", link: "javascript:alert(1)" }), /https/);
  const n = cleanNotice({ title: "  KCET  date ", body: "April 18", link: "/lecture", tone: "exam", audience: "KCET", startsAt: 10, endsAt: 20 });
  assert.equal(n.title, "KCET date");
  assert.equal(n.linkLabel, "Open");
  assert.throws(() => cleanNotice({ title: "Exam", startsAt: 20, endsAt: 10 }), /end date/);
  const list = [
    { id: "a", title: "A", active: true, startsAt: 5, endsAt: 50, audience: "all" },
    { id: "b", title: "B", active: true, startsAt: 100, audience: "NEET" },
    { id: "c", title: "C", active: false, startsAt: 1 },
    { id: "d", title: "D", active: true, startsAt: 1, endsAt: 9 },
  ];
  assert.deepEqual(liveNotices(list, 10).map((x) => x.id), ["a"]);
  assert.deepEqual(liveNotices(list, 200).map((x) => x.id), ["b"]);
  assert.deepEqual(noticesForExam(liveNotices(list, 200), "JEE"), []);
});

test("feedback: validation and daily limit", () => {
  assert.throws(() => cleanFeedback({ message: "hi" }), /more/);
  const f = cleanFeedback({ message: "  Video won't play  ", category: "nope" });
  assert.equal(f.category, "other");
  assert.equal(f.message, "Video won't play");
  const now = Date.UTC(2026, 11, 6, 6);
  assert.equal(feedbackAllowance(null, now).allowed, true);
  assert.equal(feedbackAllowance({ day: istDateKey(now), count: FEEDBACK_PER_DAY }, now).allowed, false);
  assert.equal(feedbackAllowance({ day: "2020-01-01", count: 99 }, now).count, 0);
});

test("every built-in trick passes the editor's validator", () => {
  for (const t of TRICKS) assert.deepEqual(trickProblems(cleanTrick(t)), [], t.id);
});

test("mergeTricks applies edits, hides deleted, appends new, ignores invalid", () => {
  const [a, b] = TRICKS;
  const edited = { ...a, title: "Edited" };
  const added = { ...cleanTrick(b), id: "new-trick-1", title: "Brand new" };
  const merged = mergeTricks(TRICKS, { [a.id]: edited, [b.id]: { deleted: true }, "new-trick-1": added, "bad-one": { id: "bad-one" } });
  assert.equal(merged[0].title, "Edited");
  assert.ok(!merged.some((t) => t.id === b.id));
  assert.equal(merged.at(-1).id, "new-trick-1");
  assert.ok(!merged.some((t) => t.id === "bad-one"));
  assert.equal(merged.length, TRICKS.length);
  assert.equal(mergeTricks(TRICKS, null), TRICKS);
  assert.ok(trickProblems({ ...cleanTrick(a), practice: { ...a.practice, options: ["1", "1", "2", "3"] } }).some((p) => /differ/.test(p)));
});

test("monthly income from Razorpay payments", () => {
  const now = Date.UTC(2026, 11, 15);
  const sec = (y, m, d) => Date.UTC(y, m, d) / 1000;
  const income = monthlyIncome([
    { status: "captured", amount: 9900, amount_refunded: 0, created_at: sec(2026, 11, 2) },
    { status: "refunded", amount: 9900, amount_refunded: 9900, created_at: sec(2026, 11, 3) },
    { status: "failed", amount: 9900, created_at: sec(2026, 11, 4) },
    { status: "captured", amount: 19900, created_at: sec(2026, 10, 20) },
    { status: "captured", amount: 100, created_at: sec(2025, 1, 1) }, // outside the window
  ], 3, now);
  assert.deepEqual(income.map((r) => r.month), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(income[2], { month: "2026-12", gross: 198, refunded: 99, net: 99, payments: 2, failed: 1 });
  assert.equal(income[1].net, 199);
});

test("subscription summary", () => {
  const s = summarizeSubscriptions([
    { id: "s1", status: "active", plan_id: "plan_h", paid_count: 3, notes: { uid: "u1", tier: "haiku" } },
    { id: "s2", status: "cancelled", plan_id: "plan_s", paid_count: 1, notes: {} },
    { id: "s3", status: "halted", plan_id: "plan_s", paid_count: 2 },
  ], { plan_s: "sonnet" });
  assert.equal(s.counts.active, 1);
  assert.equal(s.counts.cancelled, 1);
  assert.equal(s.counts.halted, 1);
  assert.equal(s.renewals, 3);
  assert.deepEqual(s.activeByTier, { haiku: 1 });
  assert.equal(s.rows[1].tier, "sonnet");
});
