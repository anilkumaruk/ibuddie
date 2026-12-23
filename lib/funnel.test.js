import test from "node:test";
import assert from "node:assert/strict";
import { funnel, hasPaid, planHistory } from "./funnel.js";

const DAY = 86400000;
const NOW = 1000 * DAY;

test("funnel counts each step as a share of sign-ups in the window", () => {
  const rows = [
    { uid: "a", method: "Google", createdAt: NOW - 2 * DAY, lastSeenAt: NOW },
    { uid: "b", method: "Phone", createdAt: NOW - 3 * DAY, lastSeenAt: NOW - 3 * DAY + 1000 },
    { uid: "c", method: "Google", createdAt: NOW - 5 * DAY, lastSeenAt: NOW - DAY },
    { uid: "g", method: "Guest", createdAt: NOW - DAY },
    { uid: "old", method: "Google", createdAt: NOW - 40 * DAY, lastSeenAt: NOW },
  ];
  const docs = new Map([
    ["a", { usage: { costCalls: { "2026-12": 4 } }, user: { totalTestsCompleted: 2, subscriptions: { pro: { subscriptionId: "sub_1" } } }, trial: { startedAt: 1 } }],
    ["b", { user: { totalDoubtsAsked: 1 } }],
    ["c", { trial: { startedAt: 1 }, season: { paidAt: 5 } }],
    ["old", { trial: { startedAt: 1 } }],
  ]);
  const f = funnel(rows, docs, { now: NOW, days: 30 });
  assert.deepEqual(Object.fromEntries(f.steps.map((s) => [s.key, s.count])), { signedUp: 3, cameBack: 2, usedAi: 2, tookTest: 1, trial: 2, paid: 2 });
  assert.equal(f.steps[5].pct, 67);
  assert.equal(funnel(rows, docs, { now: NOW, days: 0 }).steps[0].count, 4);
});

test("hasPaid: Razorpay subscription or Season Pass, not team grants", () => {
  assert.equal(hasPaid({ subscriptions: { pro: { active: true, grantedBy: "x" } } }, null), false);
  assert.equal(hasPaid({ subscriptions: { pro: { active: false, subscriptionId: "s" } } }, null), true);
  assert.equal(hasPaid({}, { paidAt: 1 }), true);
});

test("planHistory: active first, then newest", () => {
  const h = planHistory({
    subscriptions: { trial: { active: true }, pro: { active: true, expiresAt: NOW + DAY, grantedBy: "team@x", grantedAt: NOW - DAY, status: "admin_grant" }, starter: { active: false, expiresAt: NOW - 9 * DAY, subscriptionId: "s", status: "subscription.cancelled" } },
    trial: { planId: "elite", startedAt: NOW - 20 * DAY, expiresAt: NOW - 13 * DAY, active: true },
    season: { planId: "pro", paidAt: NOW - 5 * DAY, expiresAt: NOW + 50 * DAY, active: true, amount: 49900 },
  }, NOW);
  assert.deepEqual(h.map((x) => [x.kind, x.state]), [["Given by the team", "active"], ["Season Pass", "active"], ["Monthly (Razorpay)", "ended"], ["Free trial", "ended"]]);
  assert.equal(h[1].amount, 499);
  assert.equal(h[2].status, "cancelled");
  assert.equal(h[0].status, null);
});
