import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeIndianPhone, displayPhone, cleanParam, cleanAnnouncement, firstName, weeklyParams, sendTemplate, TEMPLATES,
} from "./whatsapp.js";

test("Indian mobile numbers are normalised; anything else is refused", () => {
  assert.equal(normalizeIndianPhone("+91 98765 43210"), "919876543210");
  assert.equal(normalizeIndianPhone("098765-43210"), "919876543210");
  assert.equal(normalizeIndianPhone("9876543210"), "919876543210");
  assert.equal(normalizeIndianPhone("5876543210"), null); // not a mobile
  assert.equal(normalizeIndianPhone("98765"), null);
  assert.equal(normalizeIndianPhone(""), null);
  assert.equal(displayPhone("919876543210"), "+91 98765 43210");
});

test("template parameters lose new lines and long runs of spaces", () => {
  assert.equal(cleanParam("KCET date out\n\nRevise   Physics\t now"), "KCET date out · Revise Physics · now");
  assert.equal(cleanParam("\nhello\n"), "hello");
  assert.throws(() => cleanAnnouncement("   "), /Write the message/);
  assert.throws(() => cleanAnnouncement("x".repeat(901)), /under 900/);
  assert.equal(firstName("Anil Kumar"), "Anil");
  assert.equal(firstName(""), "there");
});

test("weekly report values", () => {
  const now = Date.UTC(2026, 11, 14, 8); // 14 Dec 2026
  assert.deepEqual(weeklyParams({ name: "Anil Kumar", doubts: 12, tests: 2, avgPct: 71.6, streak: 4 }, now), ["Anil", "8–14 Dec", "12", "2", "72%", "4"]);
  assert.equal(weeklyParams({ name: "A", doubts: -3, tests: 0, avgPct: NaN, streak: 0 }, now)[4], "no tests yet");
  assert.equal(weeklyParams({ name: "A", doubts: -3, tests: 0, streak: 0 }, now)[2], "0");
});

test("sendTemplate builds the Cloud API call and reports failures without throwing", async () => {
  let seen;
  const ok = await sendTemplate({
    to: "919876543210", template: TEMPLATES.welcome, params: ["Anil"], token: "t", phoneId: "123",
    fetchImpl: async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ messages: [{ id: "wamid.1" }] }) }; },
  });
  assert.deepEqual(ok, { ok: true, id: "wamid.1" });
  assert.match(seen.url, /\/123\/messages$/);
  const body = JSON.parse(seen.init.body);
  assert.equal(body.template.name, "ibuddie_welcome");
  assert.deepEqual(body.template.components[0].parameters, [{ type: "text", text: "Anil" }]);
  assert.equal(seen.init.headers.Authorization, "Bearer t");

  const bad = await sendTemplate({ to: "91", template: "x", token: "t", fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: { message: "Template not found" } }) }) });
  assert.deepEqual(bad, { ok: false, error: "Template not found" });
  assert.equal((await sendTemplate({ to: "91", template: "x", token: "" })).ok, false);
});
