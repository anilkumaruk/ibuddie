import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { callModel, retryable, fallbackEnabled } from "./callModel.js";
import { geminiContents, geminiBody, PLAIN_MATHS } from "./gemini.js";
import { ROUTES } from "./models.js";

// A fake network: Anthropic answers with `anthropic` (status or "throw"), Gemini with SSE / JSON.
let calls;
let anthropic;
const realFetch = globalThis.fetch;
const sse = (objs) => new Response(objs.map((o) => `data: ${JSON.stringify(o)}\n\n`).join(""), { status: 200 });

beforeEach(() => {
  calls = [];
  process.env.ENABLE_GEMINI_FALLBACK = "true";
  process.env.GEMINI_API_KEY = "test";
  process.env.ANTHROPIC_API_KEY = "test";
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body });
    if (String(url).includes("anthropic")) {
      if (anthropic === "throw") throw new Error("ECONNRESET");
      return new Response(JSON.stringify({ error: { type: "overloaded_error" } }), { status: anthropic });
    }
    if (String(url).includes("streamGenerateContent")) {
      return sse([
        { candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: "t = " }] } }] },
        { candidates: [{ content: { parts: [{ text: "2 s" }] } }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 4, thoughtsTokenCount: 10 } },
      ]);
    }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "[]" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 2 } }), { status: 200 });
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.ENABLE_GEMINI_FALLBACK;
});

const ask = (route, extra = {}) => callModel(route, { system: "Tutor.", messages: [{ role: "user", content: "Time to fall 20 m?" }], ...extra });

test("an overloaded Spark call is answered by the fast fallback, streamed as plain text", async () => {
  anthropic = 529;
  const used = [];
  const r = await ask("fastDoubt", { stream: true, onUsage: (u) => used.push(u) });
  assert.equal(r.ok, true);
  assert.equal(await new Response(r.body).text(), "t = 2 s");
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, new RegExp(`${ROUTES.fallback.model}:streamGenerateContent`));
  assert.deepEqual(calls[1].body.generationConfig, { maxOutputTokens: ROUTES.fastDoubt.maxTokens, thinkingConfig: { thinkingBudget: 0 } });
  assert.equal(calls[1].body.systemInstruction.parts[0].text, `Tutor.\n\n${PLAIN_MATHS}`);
  assert.deepEqual(used, [{ in: 50, audioIn: 0, cacheRead: 0, out: 14, model: ROUTES.fallback.model, route: "fastDoubt" }]);
});

test("Mind (Sonnet) falls back to the deep model with low thinking and headroom", async () => {
  anthropic = 500;
  const r = await ask("deepDoubt", { stream: true });
  assert.equal(r.ok, true);
  assert.match(calls[1].url, new RegExp(ROUTES.fallbackDeep.model));
  assert.deepEqual(calls[1].body.generationConfig.thinkingConfig, { thinkingLevel: "low" });
  assert.equal(calls[1].body.generationConfig.maxOutputTokens, ROUTES.deepDoubt.maxTokens + ROUTES.fallbackDeep.thinkingHeadroom);
});

test("non-streaming routes (mock tests) fall back too, and an unreachable Anthropic counts", async () => {
  anthropic = "throw";
  const r = await ask("mockTest");
  assert.equal(r.ok, true);
  assert.equal(r.text, "[]");
  assert.match(calls[1].url, /:generateContent$/);
  assert.equal(calls[1].body.generationConfig.maxOutputTokens, ROUTES.mockTest.maxTokens);
});

test("no fallback for our own bad requests, or when the switch is off", async () => {
  anthropic = 400;
  let r = await ask("fastDoubt");
  assert.equal(r.ok, false);
  assert.equal(r.status, 400);
  assert.equal(calls.length, 1);

  calls = [];
  anthropic = 529;
  process.env.ENABLE_GEMINI_FALLBACK = "false";
  r = await ask("fastDoubt");
  assert.equal(r.ok, false);
  assert.equal(r.status, 529);
  assert.equal(calls.length, 1);
});

test("retryable, the switch and message conversion", () => {
  assert.deepEqual([429, 500, 529, 502, 400, 401, 413].map(retryable), [true, true, true, true, false, false, false]);
  for (const v of ["1", "true", "ON", " yes "]) {
    process.env.ENABLE_GEMINI_FALLBACK = v;
    assert.equal(fallbackEnabled(), true, v);
  }
  process.env.ENABLE_GEMINI_FALLBACK = "";
  assert.equal(fallbackEnabled(), false);
  assert.deepEqual(geminiContents([
    { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAA" } }, { type: "text", text: "Solve" }] },
    { role: "assistant", content: "Sure" },
  ]), [
    { role: "user", parts: [{ inline_data: { mime_type: "image/jpeg", data: "AAA" } }, { text: "Solve" }] },
    { role: "model", parts: [{ text: "Sure" }] },
  ]);
  assert.equal(geminiBody(ROUTES.fallback, { messages: [{ role: "user", content: "x" }], maxTokens: 10 }).systemInstruction.parts[0].text, PLAIN_MATHS);
});
