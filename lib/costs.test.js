import test from "node:test";
import assert from "node:assert/strict";
import { callCostUsd, callCostInr, FX_INR, PRICES } from "./ai/prices.js";
import { costUpdates, recordCost, summarizeCosts, planEconomics, cleanCostAlerts, overBudget, fieldKey, PLAN_BUDGET_INR } from "./costs.js";
import { ROUTES } from "./ai/models.js";
import { DEFAULT_PLANS } from "./plans.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const NOW = Date.UTC(2026, 11, 8, 6); // 2026-12-08 11:30 IST

test("prices: spec §7 table, cache writes at 1.25×, ₹ all-in", () => {
  near(callCostUsd("claude-haiku-5-5", { in: 1e6, out: 1e6 }), 0.6);
  near(callCostUsd("claude-haiku-5-5", { cacheRead: 1e6 }), 0.01);
  near(callCostUsd("claude-haiku-5-5", { cacheWrite: 1e6 }), 0.125);
  near(callCostUsd("claude-sonnet-5-5", { in: 1e6, cacheRead: 1e6, out: 1e6 }), 12.1);
  near(callCostInr("claude-sonnet-5-5", { out: 1e6 }), 10 * FX_INR);
  assert.equal(callCostUsd("ollama", { in: 5000, out: 5000 }), 0);
  assert.equal(callCostUsd("unknown-model", { in: 1e6 }), 0);
  assert.equal(FX_INR, 115.84);
  // A typical Spark doubt (spec §5 says ≈ ₹0.056): ~600 cached + 150 fresh in, ~800 out.
  const doubt = callCostInr("claude-haiku-5-5", { in: 150, cacheRead: 600, out: 800 });
  assert.ok(doubt > 0.03 && doubt < 0.08, String(doubt));
  // Every routed model has a price.
  for (const r of Object.values(ROUTES)) assert.ok(PRICES[r.model], r.model);
});

test("costUpdates builds the costDaily and per-student writes", () => {
  const inc = (n) => ({ inc: n });
  const u = costUpdates(inc, { uid: "u1", plan: "pro", route: "fastDoubt", model: "gemini-2.5-flash-lite", tokens: { in: 1000, out: 500, cacheRead: -4 }, now: NOW });
  assert.equal(u.date, "2026-12-08");
  assert.deepEqual(u.daily.byModel["gemini-2_5-flash-lite"].calls, { inc: 1 });
  assert.deepEqual(u.daily.tokens.cacheRead, { inc: 0 });
  assert.deepEqual(u.daily.byPlan.pro.calls, { inc: 1 });
  assert.deepEqual(u.student.cost["2026-12"], { inc: u.inr });
  assert.equal(u.student.plan, "pro");
  assert.equal(fieldKey("a.b/c"), "a_b_c");
});

test("recordCost writes both docs in one batch", async () => {
  const writes = [];
  const db = {
    collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}` }) }),
    batch: () => ({ set: (ref, data, opts) => writes.push([ref.path, data, opts]), commit: async () => {} }),
  };
  const r = await recordCost(db, (n) => n, { uid: "u9", plan: "free", route: "fastDoubt", model: "claude-haiku-5-5", tokens: { in: 1e6 }, now: NOW });
  near(r.inr, 0.1 * FX_INR);
  assert.deepEqual(writes.map((w) => w[0]), ["costDaily/2026-12-08", "aiUsage/u9"]);
  assert.ok(writes.every((w) => w[2].merge));
});

test("summarizeCosts: series, month breakdown, cache hit rate, alerts", () => {
  const docs = {
    "2026-11-30": { calls: 99, inr: 999 },
    "2026-12-01": { calls: 10, inr: 100, tokens: { in: 100, cacheRead: 300, cacheWrite: 100, out: 50 }, byPlan: { free: { calls: 10, inr: 100 } }, byFeature: { fastDoubt: { calls: 10, inr: 100 } } },
    "2026-12-08": { calls: 5, inr: 700, tokens: { in: 100, cacheRead: 400 }, byPlan: { pro: { calls: 5, inr: 700 } } },
  };
  const s = summarizeCosts(docs, ["2026-12-07", "2026-12-08"], { dailyInr: 600, monthlyInr: 12000 }, NOW);
  assert.deepEqual(s.days.map((d) => d.inr), [0, 700]);
  assert.equal(s.today.inr, 700);
  assert.equal(s.month.calls, 15); // Nov 30 excluded
  assert.equal(s.month.inr, 800);
  assert.deepEqual(s.month.byPlan, { free: { calls: 10, inr: 100 }, pro: { calls: 5, inr: 700 } });
  near(s.month.cacheHitRate, 700 / 1000);
  assert.deepEqual(s.alerts, [{ kind: "daily", inr: 700, limit: 600 }]);
  assert.equal(summarizeCosts({}, ["2026-12-08"], cleanCostAlerts({}), NOW).month.cacheHitRate, null);
});

test("planEconomics and budgets", () => {
  const rows = planEconomics({ pro: { calls: 100, inr: 300 }, free: { calls: 40, inr: 2 } }, { pro: 2, starter: 0 }, DEFAULT_PLANS, { pro: 2, free: 4 });
  const pro = rows.find((r) => r.plan === "pro");
  assert.equal(pro.revenue, 798);
  near(pro.costShare, 300 / 798);
  assert.equal(pro.perStudent, 150);
  assert.equal(rows.find((r) => r.plan === "free").revenue, null);
  assert.deepEqual(rows.map((r) => r.plan), ["free", "starter", "pro", "elite", "guest"]);
  assert.deepEqual(PLAN_BUDGET_INR, { free: 10, starter: 109, pro: 219, elite: 385 });
  assert.equal(overBudget("starter", 110), true);
  assert.equal(overBudget("guest", 999), false);
  assert.deepEqual(cleanCostAlerts({ dailyUsd: 5, monthlyUsd: 100 }), { dailyInr: 425, monthlyInr: 8500 });
  assert.deepEqual(cleanCostAlerts({ dailyInr: "250", monthlyInr: -1 }), { dailyInr: 250, monthlyInr: 12000 });
});
