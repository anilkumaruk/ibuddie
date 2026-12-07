import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PLANS, cleanPlan, mergePlans, activePlanId, activeSubscription, dailyLimit, planForMore, planById } from "./plans.js";

const now = 1_000_000;
const live = (extra = {}) => ({ active: true, expiresAt: now + 1000, ...extra });

test("defaults match the published plans", () => {
  assert.deepEqual(DEFAULT_PLANS.map((p) => [p.id, p.price]), [["free", 0], ["starter", 199], ["pro", 399], ["elite", 699]]);
  for (const p of DEFAULT_PLANS) assert.deepEqual(cleanPlan(p, p.id), p);
  assert.ok(DEFAULT_PLANS.find((p) => p.id === "elite").features.some((x) => x.text === "Parent progress dashboard" && x.soon));
});

test("cleanPlan validates and trims", () => {
  const p = cleanPlan({ name: "  Pro  ", price: "449", features: ["  A  ", { text: "B", soon: 1 }, { text: " " }], limits: { haiku: 5 }, tone: "neon" }, "pro");
  assert.equal(p.name, "Pro");
  assert.equal(p.price, 449);
  assert.deepEqual(p.features, [{ text: "A", soon: false }, { text: "B", soon: true }]);
  assert.deepEqual(p.limits, { haiku: 5, sonnet: 0 });
  assert.equal(p.tone, "gold");
  assert.equal(cleanPlan({ name: "Free", price: 99, features: ["x"] }, "free").price, 0);
  assert.throws(() => cleanPlan({ name: "Pro", price: 0, features: ["x"] }, "pro"), /price/);
  assert.throws(() => cleanPlan({ name: "Pro", price: 10.5, features: ["x"] }, "pro"), /price/);
  assert.throws(() => cleanPlan({ name: "Pro", price: 10, features: [] }, "pro"), /feature/);
  assert.throws(() => cleanPlan({ name: "Pro", price: 10, features: ["x"], limits: { haiku: -1 } }, "pro"), /haiku/);
  assert.throws(() => cleanPlan({ name: "X", price: 10, features: ["x"] }, "gold"), /Unknown/);
});

test("mergePlans keeps order and falls back on bad edits", () => {
  const plans = mergePlans({ pro: { price: 449 }, elite: { price: -5 } });
  assert.equal(planById(plans, "pro").price, 449);
  assert.equal(planById(plans, "pro").name, "Pro");
  assert.equal(planById(plans, "elite").price, 699);
  assert.deepEqual(plans.map((p) => p.id), ["free", "starter", "pro", "elite"]);
});

test("activePlanId picks the best live plan, counting old per-model subscriptions", () => {
  assert.equal(activePlanId({}, now), "free");
  assert.equal(activePlanId({ haiku: live() }, now), "starter");
  assert.equal(activePlanId({ sonnet: live(), starter: live() }, now), "pro");
  assert.equal(activePlanId({ elite: live(), sonnet: live() }, now), "elite");
  assert.equal(activePlanId({ elite: { active: true, expiresAt: now - 1 } }, now), "free");
  assert.equal(activePlanId({ pro: { active: false, expiresAt: now + 1000 } }, now), "free");
  assert.deepEqual(activeSubscription({ sonnet: live({ subscriptionId: "sub_1" }) }, now), { key: "sonnet", planId: "pro", active: true, expiresAt: now + 1000, subscriptionId: "sub_1" });
  assert.equal(activeSubscription({}, now), null);
});

test("daily limits and the paywall's suggested plan", () => {
  const free = planById(DEFAULT_PLANS, "free");
  assert.equal(dailyLimit(free, "haiku"), 10);
  assert.equal(dailyLimit(free, "sonnet"), 0);
  assert.equal(dailyLimit(free, "ibuddie"), Infinity);
  assert.equal(planForMore(DEFAULT_PLANS, "haiku", 10).id, "starter");
  assert.equal(planForMore(DEFAULT_PLANS, "sonnet", 0).id, "pro");
  assert.equal(planForMore(DEFAULT_PLANS, "sonnet", 40), null);
});
