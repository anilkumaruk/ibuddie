import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PLANS, cleanPlan, mergePlans, activePlanId, activeSubscription, featureLimit, planForMore, planById, allowanceText } from "./plans.js";

const now = 1_000_000;
const live = (extra = {}) => ({ active: true, expiresAt: now + 1000, ...extra });

test("defaults match the published plans", () => {
  assert.deepEqual(DEFAULT_PLANS.map((p) => [p.id, p.price]), [["free", 0], ["starter", 199], ["pro", 399], ["elite", 699]]);
  for (const p of DEFAULT_PLANS) assert.deepEqual(cleanPlan(p, p.id), p);
  assert.ok(DEFAULT_PLANS.find((p) => p.id === "elite").features.some((x) => x.text === "Parent progress dashboard" && x.soon));
});

test("cleanPlan validates and trims", () => {
  const p = cleanPlan({ name: "  Pro  ", price: "449", features: ["  A  ", { text: "B", soon: 1 }, { text: " " }], limits: { fastDoubt: "60", deepDoubt: "" }, tone: "neon" }, "pro");
  assert.equal(p.name, "Pro");
  assert.equal(p.price, 449);
  assert.deepEqual(p.features, [{ text: "A", soon: false }, { text: "B", soon: true }]);
  // Unset limits keep the built-in Pro values.
  assert.deepEqual(p.limits, { fastDoubt: 60, deepDoubt: 25, mockTestLive: 60, studyPlan: 8, viva: 5, lecture: 1, assistant: 0 });
  assert.equal(p.tone, "gold");
  assert.equal(cleanPlan({ name: "Free", price: 99, features: ["x"] }, "free").price, 0);
  assert.throws(() => cleanPlan({ name: "Pro", price: 0, features: ["x"] }, "pro"), /price/);
  assert.throws(() => cleanPlan({ name: "Pro", price: 10.5, features: ["x"] }, "pro"), /price/);
  assert.throws(() => cleanPlan({ name: "Pro", price: 10, features: [] }, "pro"), /feature/);
  assert.throws(() => cleanPlan({ name: "Pro", price: 10, features: ["x"], limits: { viva: -1 } }, "pro"), /Voice viva/);
  assert.throws(() => cleanPlan({ name: "X", price: 10, features: ["x"] }, "gold"), /Unknown/);
});

test("plans saved with the old per-model limits get the spec's per-feature limits", () => {
  const plans = mergePlans({ starter: { name: "Starter", price: 199, features: ["x"], limits: { haiku: 30, sonnet: 0 } } });
  assert.deepEqual(planById(plans, "starter").limits, planById(DEFAULT_PLANS, "starter").limits);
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

test("spec §2 limits and the paywall's suggested plan", () => {
  const lim = (id) => planById(DEFAULT_PLANS, id).limits;
  assert.deepEqual(lim("free"), { fastDoubt: 5, deepDoubt: 0, mockTestLive: 0, studyPlan: 0, viva: 0, lecture: 0, assistant: 0 });
  assert.deepEqual(lim("starter"), { fastDoubt: 30, deepDoubt: 10, mockTestLive: 30, studyPlan: 4, viva: 0, lecture: 0, assistant: 0 });
  assert.deepEqual(lim("pro"), { fastDoubt: 45, deepDoubt: 25, mockTestLive: 60, studyPlan: 8, viva: 5, lecture: 1, assistant: 0 });
  assert.deepEqual(lim("elite"), { fastDoubt: 75, deepDoubt: 50, mockTestLive: 60, studyPlan: 15, viva: 10, lecture: 2, assistant: 30 });
  const free = planById(DEFAULT_PLANS, "free");
  assert.equal(featureLimit(free, "fastDoubt"), 5);
  assert.equal(featureLimit(free, "nope"), Infinity);
  assert.equal(planForMore(DEFAULT_PLANS, "fastDoubt", 5).id, "starter");
  assert.equal(planForMore(DEFAULT_PLANS, "deepDoubt", 0).id, "starter");
  assert.equal(planForMore(DEFAULT_PLANS, "viva", 0).id, "pro");
  assert.equal(planForMore(DEFAULT_PLANS, "deepDoubt", 50), null);
  assert.equal(allowanceText("fastDoubt", 30), "30 iBuddie Spark doubts a day");
  assert.equal(allowanceText("deepDoubt", 1), "1 iBuddie Mind doubt a month");
});
