import test from "node:test";
import assert from "node:assert/strict";
import { ROUTES, FAST_MODEL, DEEP_MODEL, HISTORY_TURNS, resolveRoute, trimHistory } from "./models.js";
import { buildAnthropicBody, usageFrom, callModel } from "./callModel.js";

test("routes use only the current Claude models", () => {
  assert.equal(FAST_MODEL, "claude-haiku-5-5");
  assert.equal(DEEP_MODEL, "claude-sonnet-5-5");
  for (const [k, r] of Object.entries(ROUTES)) {
    if (r.provider === "anthropic") assert.ok([FAST_MODEL, DEEP_MODEL].includes(r.model), k);
  }
});

test("deep override swaps the model, keeps caps, drops disabled thinking", () => {
  const r = resolveRoute("mockTest", { deep: true });
  assert.equal(r.model, DEEP_MODEL);
  assert.equal(r.maxTokens, ROUTES.mockTest.maxTokens);
  assert.equal("thinking" in r, false);
  assert.equal(resolveRoute("mockTest").model, FAST_MODEL);
  assert.throws(() => resolveRoute("nope"));
});

test("trimHistory keeps the last N and starts on a user turn", () => {
  const h = Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
  const t = trimHistory(h, 6);
  assert.equal(t[0].role, "user");
  assert.ok(t.length <= 6);
  assert.equal(t.at(-1).content, "m8");
  assert.deepEqual(trimHistory(null, 6), []);
  assert.deepEqual(trimHistory([{ role: "ai", content: "x" }, { role: "user", content: "" }], 6), []);
});

test("request body: cached system block, cap, history trim, thinking off on Haiku", () => {
  const history = Array.from({ length: HISTORY_TURNS + 10 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `h${i}` }));
  const body = buildAnthropicBody(resolveRoute("fastDoubt"), {
    system: "SYS",
    messages: [...history, { role: "user", content: "Q" }],
    stream: true,
  });
  assert.equal(body.model, FAST_MODEL);
  assert.equal(body.max_tokens, 1000);
  assert.deepEqual(body.system, [{ type: "text", text: "SYS", cache_control: { type: "ephemeral" } }]);
  assert.deepEqual(body.thinking, { type: "disabled" });
  assert.equal(body.stream, true);
  assert.equal(body.messages.at(-1).content, "Q");
  assert.ok(body.messages.length <= HISTORY_TURNS + 1);
  assert.equal(body.messages[0].role, "user");

  const deep = buildAnthropicBody(resolveRoute("deepDoubt"), { system: "S", messages: [{ role: "user", content: "Q" }] });
  assert.equal(deep.model, DEEP_MODEL);
  assert.equal("thinking" in deep, false);
  assert.equal("stream" in deep, false);
  assert.equal("temperature" in deep, false);

  const single = buildAnthropicBody(resolveRoute("mockTest"), { system: "S", messages: [{ role: "user", content: "go" }] });
  assert.equal(single.messages.length, 1);
});

test("usageFrom reads the cache fields", () => {
  assert.deepEqual(usageFrom({ input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 900, cache_creation_input_tokens: 3 }), {
    in: 5, out: 7, cacheRead: 900, cacheWrite: 3,
  });
});

function mockFetch(response) {
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return response();
  };
  return { calls, restore: () => (globalThis.fetch = orig) };
}

test("non-streaming: joins text blocks only, reports usage once", async () => {
  const m = mockFetch(() => Response.json({
    content: [{ type: "thinking", thinking: "" }, { type: "text", text: "[1," }, { type: "text", text: "2]" }],
    usage: { input_tokens: 10, output_tokens: 4, cache_read_input_tokens: 600 },
    stop_reason: "end_turn",
  }));
  const seen = [];
  try {
    const r = await callModel("pyq", { system: "S", messages: [{ role: "user", content: "go" }], onUsage: (u) => seen.push(u) });
    assert.equal(r.ok, true);
    assert.equal(r.text, "[1,2]");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].cacheRead, 600);
    assert.equal(seen[0].model, FAST_MODEL);
  } finally {
    m.restore();
  }
});

test("failure: returns the status and never reports usage", async () => {
  const m = mockFetch(() => new Response("overloaded", { status: 529 }));
  let charged = false;
  const origErr = console.error;
  console.error = () => {};
  try {
    const r = await callModel("fastDoubt", { system: "S", messages: [{ role: "user", content: "q" }], stream: true, onUsage: () => (charged = true) });
    assert.equal(r.ok, false);
    assert.equal(r.status, 529);
    assert.equal(charged, false);
  } finally {
    m.restore();
    console.error = origErr;
  }
});

test("streaming: emits text deltas, reports cumulative usage at the end", async () => {
  const events = [
    { type: "message_start", message: { usage: { input_tokens: 20, cache_read_input_tokens: 700, output_tokens: 1 } } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "Hel" } },
    { type: "content_block_delta", delta: { type: "text_delta", text: "lo" } },
    { type: "message_delta", usage: { output_tokens: 9 } },
  ];
  const sse = events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join("");
  const m = mockFetch(() => new Response(sse, { status: 200 }));
  const seen = [];
  try {
    const r = await callModel("fastDoubt", { system: "S", messages: [{ role: "user", content: "q" }], stream: true, onUsage: (u) => seen.push(u) });
    assert.equal(r.ok, true);
    assert.equal(await new Response(r.body).text(), "Hello");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].in, 20);
    assert.equal(seen[0].cacheRead, 700);
    assert.equal(seen[0].out, 9);
    assert.equal(m.calls[0].body.system[0].cache_control.type, "ephemeral");
  } finally {
    m.restore();
  }
});
