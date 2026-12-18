import { test } from "node:test";
import assert from "node:assert/strict";
import {
  esc, textToHtml, cleanSubject, cleanBody, welcomeEmail, weeklyEmail, announcementEmail, receiptEmail, planEndingEmail,
  weekStartIST, weekLabelIST, dayKeyIST, willRenew, sendBatch, firstNameOf,
} from "./email.js";

test("text is escaped and links become clickable", () => {
  assert.equal(esc(`<b>"Tom" & 'Jerry'</b>`), "&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;");
  const html = textToHtml("KCET is open <now>\nsee https://cetonline.karnataka.gov.in\n\nSecond para");
  assert.match(html, /&lt;now&gt;<br>/);
  assert.match(html, /<a href="https:\/\/cetonline\.karnataka\.gov\.in"/);
  assert.equal((html.match(/<p /g) || []).length, 2);
});

test("subject and body limits", () => {
  assert.throws(() => cleanSubject("  "), /subject/);
  assert.throws(() => cleanSubject("x".repeat(121)), /under 120/);
  assert.equal(cleanSubject("  KCET   dates  "), "KCET dates");
  assert.throws(() => cleanBody(""), /message/);
  assert.equal(cleanBody("a\r\n\n\n\nb"), "a\n\nb");
  assert.equal(firstNameOf("  Anil Kumar "), "Anil");
  assert.equal(firstNameOf(""), "there");
});

test("each email has a subject, HTML and plain text; only optional kinds get unsubscribe", () => {
  const u = "https://ai.ibuddie.in/api/email?action=unsubscribe&u=x&t=y";
  const mails = [
    welcomeEmail({ name: "Anil" }),
    weeklyEmail({ name: "Anil", week: "7–13 Dec", doubts: 12, totalDoubts: 40, tests: 2, avgPct: 71.6, streak: 4, unsubscribeUrl: u }),
    announcementEmail({ subject: "KCET dates", text: "Registration is open.", unsubscribeUrl: u }),
    receiptEmail({ name: "Anil", planName: "Pro", until: Date.UTC(2027, 0, 15), renews: true }),
    planEndingEmail({ name: "Anil", planName: "Pro", until: Date.UTC(2027, 0, 15) }),
  ];
  for (const m of mails) {
    assert.ok(m.subject && m.html.startsWith("<!doctype html>") && m.text.length > 20);
  }
  assert.ok(!mails[0].html.includes("Unsubscribe") && !mails[3].html.includes("Unsubscribe"));
  assert.ok(mails[1].html.includes("Unsubscribe") && mails[2].text.includes(u));
  assert.match(mails[1].html, /72%/);
  assert.match(mails[3].text, /15 January 2027/);
  const quiet = weeklyEmail({ name: "Anil", week: "7–13 Dec", doubts: 0, totalDoubts: 3, tests: 0, avgPct: NaN, streak: 0 });
  assert.match(quiet.text, /quiet week/);
  const first = weeklyEmail({ name: "A", week: "w", doubts: null, totalDoubts: 9, tests: 0, avgPct: NaN, streak: 1 });
  assert.match(first.text, /9 so far/);
});

test("weeks start on Sunday midnight IST", () => {
  // Wed 17 Dec 2026, 10:00 IST
  const wed = Date.UTC(2026, 11, 17, 4, 30);
  const start = weekStartIST(wed);
  assert.equal(new Date(start).toISOString(), "2026-12-12T18:30:00.000Z"); // Sun 13 Dec 00:00 IST
  // Sunday 00:10 IST belongs to the new week
  assert.equal(weekStartIST(Date.UTC(2026, 11, 12, 18, 40)), start);
  // Saturday 23:50 IST is the week before
  assert.equal(weekStartIST(Date.UTC(2026, 11, 12, 18, 20)), start - 7 * 86400000);
  assert.equal(weekLabelIST(wed), "6–12 Dec");
  assert.equal(dayKeyIST(Date.UTC(2026, 11, 16, 19, 0)), "2026-12-17");
  assert.ok(willRenew("active") && willRenew("subscription.charged") && !willRenew("subscription.completed") && !willRenew(""));
});

test("sendBatch splits into 100s and reports failures without throwing", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body.length);
    return calls.length === 2 ? { ok: false, status: 429, json: async () => ({ message: "daily quota reached" }) } : { ok: true, json: async () => ({ data: [] }) };
  };
  const msgs = Array.from({ length: 150 }, (_, i) => ({ to: `s${i}@x.in`, subject: "s", html: "h", text: "t" }));
  const r = await sendBatch(msgs, { apiKey: "k", fetchImpl });
  assert.deepEqual(calls, [100, 50]);
  assert.deepEqual(r, { sent: 100, failed: 50, firstError: "daily quota reached" });
  assert.deepEqual(await sendBatch(msgs.slice(0, 2), {}), { sent: 0, failed: 2, firstError: "RESEND_API_KEY is not set" });
});
