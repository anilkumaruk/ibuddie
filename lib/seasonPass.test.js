import test from "node:test";
import assert from "node:assert/strict";
import { cleanSeasonConfig, seasonConfig, saleState, publicSeason, seasonSubscription } from "./seasonPass.js";
import { activePlanId, mergePlans, planById } from "./plans.js";
import { trustedSubscriptions } from "./collegeLicense.js";
import { decide } from "./usage.js";

const DAY = 86400000;
const now = Date.UTC(2026, 11, 21);

test("season config is validated", () => {
  assert.throws(() => cleanSeasonConfig({ price: 0, endsAt: now }), /Price/);
  assert.throws(() => cleanSeasonConfig({ price: 999, endsAt: 0, stopDays: 60 }), /end date/);
  const c = cleanSeasonConfig({ enabled: true, price: 999, planId: "nope", endsAt: now + 100 * DAY, stopDays: 60 });
  assert.equal(c.planId, "pro");
});

test("sales stop stopDays before the end, and when switched off", () => {
  const cfg = seasonConfig({ enabled: true, price: 999, endsAt: now + 100 * DAY, stopDays: 60 });
  assert.equal(saleState(cfg, now).onSale, true);
  assert.equal(saleState(cfg, now + 41 * DAY).reason, "closed");
  assert.equal(saleState(cfg, now + 101 * DAY).reason, "ended");
  assert.equal(saleState({ ...cfg, enabled: false }, now).reason, "off");
  assert.deepEqual(publicSeason({ ...cfg, enabled: false }, now), { onSale: false });
  assert.equal(publicSeason(cfg, now).price, 999);
});

test("a pass counts as its plan only while live", () => {
  const season = seasonSubscription({ active: true, planId: "pro", expiresAt: now + DAY });
  assert.equal(activePlanId({ season }, now), "pro");
  assert.equal(activePlanId({ season }, now + 2 * DAY), "free");
  assert.equal(activePlanId({ season: { ...season, active: false } }, now), "free");
});

test("the server never trusts the client's copy of a pass", async () => {
  const forged = { season: { active: true, planId: "elite", expiresAt: now + 999 * DAY } };
  assert.equal((await trustedSubscriptions(forged, async () => null)).season, undefined);
  assert.equal((await trustedSubscriptions(forged, async () => null, async () => ({ exists: false }))).season, undefined);
  const real = await trustedSubscriptions(forged, async () => null, async () => ({ exists: true, data: () => ({ active: true, planId: "pro", expiresAt: now + DAY }) }));
  assert.equal(activePlanId(real, now), "pro");
});

test("over the monthly cost cap, Mind becomes Spark and diagrams pause", () => {
  const plans = mergePlans();
  const pro = planById(plans, "pro");
  const counts = { day: { key: "x" }, month: { key: "y" } };
  const under = decide({ plans, plan: pro, counts, feature: "deepDoubt", spent: 10, now });
  assert.equal(under.allowed, true);
  assert.equal(under.body.charge, "deepDoubt");
  const deep = decide({ plans, plan: pro, counts, feature: "deepDoubt", spent: pro.costCap, now });
  assert.equal(deep.allowed, true);
  assert.equal(deep.body.charge, "fastDoubt");
  assert.equal(deep.body.downgrade, "fastDoubt");
  const img = decide({ plans, plan: pro, counts, feature: "image", spent: pro.costCap + 1, now });
  assert.equal(img.allowed, false);
  assert.equal(img.body.paused, true);
  assert.equal(decide({ plans, plan: pro, counts, feature: "fastDoubt", spent: 9999, now }).allowed, true);
});
