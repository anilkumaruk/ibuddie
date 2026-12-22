import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeEmail, trialIdentity, cleanDeviceId, cleanTrialConfig, trialConfig, trialRecord, isNewAccount, trialSubscription, trialCostCap, TRIAL_DEFAULTS } from "./trial.js";
import { activePlanId } from "./plans.js";
import { trustedSubscriptions } from "./collegeLicense.js";

const DAY = 86400000;

test("normalizeEmail folds Gmail dots, +tags and case", () => {
  assert.equal(normalizeEmail(" Ravi.Kumar+neet@Gmail.com "), "ravikumar@gmail.com");
  assert.equal(normalizeEmail("r.a.v.i@googlemail.com"), "ravi@gmail.com");
  assert.equal(normalizeEmail("a.b+x@college.edu.in"), "a.b@college.edu.in");
  assert.equal(normalizeEmail("nope"), "");
  assert.equal(normalizeEmail("+tag@gmail.com"), "");
});

test("trialIdentity prefers email, falls back to the phone's last 10 digits", () => {
  assert.equal(trialIdentity({ email: "X.Y@gmail.com", phone_number: "+919876543210" }), "email:xy@gmail.com");
  assert.equal(trialIdentity({ phone_number: "+919876543210" }), "phone:9876543210");
  assert.equal(trialIdentity({}), "");
});

test("cleanDeviceId only accepts the app's random ids", () => {
  assert.equal(cleanDeviceId("abcDEF123_-abcDEF123_-"), "abcDEF123_-abcDEF123_-");
  assert.equal(cleanDeviceId("short"), "");
  assert.equal(cleanDeviceId("../../etc/passwd/xxxxxxxx"), "");
});

test("cleanTrialConfig validates plan, days and budget", () => {
  assert.deepEqual(cleanTrialConfig({ enabled: 1, planId: "elite", days: "7", costCap: "100" }), { enabled: true, planId: "elite", days: 7, costCap: 100 });
  assert.throws(() => cleanTrialConfig({ planId: "free", days: 7, costCap: 0 }));
  assert.throws(() => cleanTrialConfig({ planId: "pro", days: 0, costCap: 0 }));
  assert.throws(() => cleanTrialConfig({ planId: "pro", days: 7, costCap: -1 }));
  assert.deepEqual(trialConfig(null), TRIAL_DEFAULTS);
});

test("only accounts created in the last 3 days count as new", () => {
  const now = 1_000 * DAY;
  assert.equal(isNewAccount(now - 2 * DAY, now), true);
  assert.equal(isNewAccount(now - 4 * DAY, now), false);
  assert.equal(isNewAccount(0, now), false);
});

test("a live trial gives its plan; an expired or switched-off one doesn't", () => {
  const now = 1_000 * DAY;
  const rec = trialRecord({ planId: "elite", days: 7, costCap: 100 }, now);
  assert.equal(rec.expiresAt, now + 7 * DAY);
  assert.equal(activePlanId({ trial: trialSubscription(rec) }, now + DAY), "elite");
  assert.equal(activePlanId({ trial: trialSubscription(rec) }, now + 8 * DAY), "free");
  assert.equal(activePlanId({ trial: trialSubscription({ ...rec, active: false }) }, now + DAY), "free");
});

test("trialCostCap applies only when the trial is what gives the plan", () => {
  const now = 1_000 * DAY;
  const trial = trialSubscription(trialRecord({ planId: "elite", days: 7, costCap: 100 }, now));
  assert.equal(trialCostCap({ trial }, now), 100);
  assert.equal(trialCostCap({ trial, elite: { active: true, expiresAt: now + 30 * DAY } }, now), null);
  assert.equal(trialCostCap({ trial: { ...trial, costCap: 0 } }, now), null);
  assert.equal(trialCostCap({}, now), null);
});

test("trustedSubscriptions replaces a client-written trial with the server's, or drops it", async () => {
  const now = Date.now();
  const forged = { trial: { active: true, planId: "elite", expiresAt: now + 365 * DAY } };
  assert.equal((await trustedSubscriptions(forged, null, null, async () => null)).trial, undefined);
  assert.equal((await trustedSubscriptions(forged)).trial, undefined);
  const rec = trialRecord({ planId: "elite", days: 7, costCap: 100 }, now);
  const subs = await trustedSubscriptions(forged, null, null, async () => rec);
  assert.equal(subs.trial.expiresAt, rec.expiresAt);
  assert.equal(activePlanId(subs, now + DAY), "elite");
});
