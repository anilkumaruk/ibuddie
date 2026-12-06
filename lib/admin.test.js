// Tests for the admin panel helpers (lib/admin.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPlatformAdmin, signInMethod, userRow, summarizeUsers, filterUsers, summarizeVideos } from "./admin.js";

test("only verified emails on ADMIN_EMAILS (or the admin claim) are admins", () => {
  const env = " Owner@Example.com , second@example.com";
  assert.equal(isPlatformAdmin({ email: "owner@example.com", email_verified: true }, env), true);
  assert.equal(isPlatformAdmin({ email: "SECOND@example.com", email_verified: true }, env), true);
  assert.equal(isPlatformAdmin({ email: "owner@example.com", email_verified: false }, env), false);
  assert.equal(isPlatformAdmin({ email: "other@example.com", email_verified: true }, env), false);
  assert.equal(isPlatformAdmin({ email: "owner@example.com", email_verified: true }, ""), false);
  assert.equal(isPlatformAdmin({ admin: true }, ""), true);
  assert.equal(isPlatformAdmin(null, env), false);
});

test("sign-in method from provider data", () => {
  assert.equal(signInMethod({ providerData: [{ providerId: "google.com" }] }), "Google");
  assert.equal(signInMethod({ providerData: [{ providerId: "phone" }] }), "Phone");
  assert.equal(signInMethod({ providerData: [{ providerId: "password" }] }), "Email");
  assert.equal(signInMethod({ providerData: [] }), "Guest");
});

const NOW = Date.parse("2026-12-06T12:00:00Z");
const day = 86400000;
const rec = (uid, provider, createdAgo, seenAgo) => ({
  uid, providerData: provider ? [{ providerId: provider }] : [],
  metadata: { creationTime: new Date(NOW - createdAgo * day).toUTCString(), lastRefreshTime: new Date(NOW - seenAgo * day).toISOString() },
});

test("summarizeUsers counts students, guests, new and active", () => {
  const rows = [rec("a", "google.com", 2, 0.5), rec("b", "phone", 10, 3), rec("c", "password", 40, 40), rec("g", null, 1, 0.1)].map(userRow);
  const s = summarizeUsers(rows, NOW, 7);
  assert.equal(s.students, 3);
  assert.equal(s.guests, 1);
  assert.equal(s.new7d, 1);
  assert.equal(s.new30d, 2);
  assert.equal(s.active1d, 1);
  assert.equal(s.active7d, 2);
  assert.deepEqual(s.byMethod, { Google: 1, Phone: 1, Email: 1 });
  assert.equal(s.signups.length, 7);
  assert.equal(s.signups.reduce((a, d) => a + d.count, 0), 1);
});

test("filterUsers matches name, email, phone digits and uid", () => {
  const rows = [
    { uid: "u1", name: "Asha Rao", email: "asha@x.in", phone: "" },
    { uid: "u2", name: "", email: "", phone: "+919876543210" },
  ];
  assert.equal(filterUsers(rows, "asha").length, 1);
  assert.equal(filterUsers(rows, "98765").length, 1);
  assert.equal(filterUsers(rows, "u2")[0].uid, "u2");
  assert.equal(filterUsers(rows, "").length, 2);
});

test("summarizeVideos totals size, duration and phone versions", () => {
  const s = summarizeVideos([
    { subject: "Physics", durationSec: 200, variants: { landscape: { bytes: 30 }, portrait: { bytes: 20 } } },
    { subject: "Biology", durationSec: 100, variants: { landscape: { bytes: 10 } } },
  ], 804);
  assert.deepEqual(s, { lessons: 2, totalTopics: 804, withPortrait: 1, bytes: 60, seconds: 300, bySubject: { Physics: 1, Biology: 1 } });
});
