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

test("webhook: statuses and replies are read from Meta's body", async () => {
  const { parseWebhook, statusMovesForward, isStopWord, explainError, maskPhone } = await import("./whatsapp.js");
  const body = { entry: [{ changes: [{ value: {
    statuses: [
      { id: "wamid.A", status: "delivered", timestamp: "1700000000" },
      { id: "wamid.B", status: "failed", timestamp: "1700000001", errors: [{ code: 131049, title: "x", error_data: { details: "held" } }] },
    ],
    messages: [{ from: "919876543210", text: { body: " STOP " } }, { from: "919876543211", button: { text: "Stop promotions" } }],
  } }] }] };
  const { statuses, inbound } = parseWebhook(body);
  assert.deepEqual(statuses[0], { id: "wamid.A", status: "delivered", at: 1700000000000, error: null });
  assert.equal(statuses[1].error.code, 131049);
  assert.match(explainError(statuses[1].error), /marketing/);
  assert.equal(explainError({ code: 1, details: "odd\nthing" }), "odd · thing");
  assert.deepEqual(inbound.map((m) => isStopWord(m.text)), [true, true]);
  assert.equal(isStopWord("stop sending physics"), false);
  assert.deepEqual(parseWebhook({}), { statuses: [], inbound: [] });
  assert.equal(statusMovesForward("read", "delivered"), false);
  assert.equal(statusMovesForward("sent", "delivered"), true);
  assert.equal(statusMovesForward("read", "failed"), true);
  assert.equal(maskPhone("919876543210"), "••••3210");
});

test("save-contact card and say-hi link point at the sending number", async () => {
  const { contactVCard, SAY_HI_URL, SENDER } = await import("./whatsapp.js");
  const v = contactVCard();
  assert.match(v, /^BEGIN:VCARD\r\nVERSION:3\.0\r\n/);
  assert.match(v, /\r\nFN:iBuddie\r\n/);
  assert.match(v, new RegExp(`TEL;TYPE=CELL:\\+${SENDER.e164}\\r\\n`));
  assert.ok(v.endsWith("END:VCARD\r\n"));
  assert.ok(!v.includes("PHOTO"));
  const withPhoto = contactVCard("A".repeat(200)).split("\r\n");
  const at = withPhoto.findIndex((l) => l.startsWith("PHOTO;"));
  assert.ok(withPhoto[at + 1].startsWith(" ") && withPhoto.every((l) => l.length <= 75));
  assert.equal(withPhoto.slice(at).filter((l) => l.startsWith("PHOTO") || l.startsWith(" ")).map((l, i) => (i ? l.slice(1) : l)).join("").split(":")[1], "A".repeat(200));
  assert.equal(SAY_HI_URL, "https://wa.me/15559362240?text=Hi%20iBuddie");
});
