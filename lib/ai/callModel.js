// The one way /api calls a model (AI_COST_PLAN_SPEC.md §1, §3). Edge-safe: plain fetch, no SDK,
// no Node APIs, so the streaming edge functions can import it.
//
// callModel(routeKey, { system, messages, uid, stream, deep, signal, onUsage })
//   system   — the stable prompt. Sent as one cached block (cache_control ephemeral), so keep
//              anything per-request (names, dates, counts) out of it and in `messages`.
//   messages — [{role, content}], last one the new user turn. Earlier turns are trimmed to the
//              route's historyTurns.
//   stream   — true: returns { ok, status, body } where body streams plain answer text.
//              false: returns { ok, status, text, usage }.
//   onUsage  — called once with { in, out, cacheRead, cacheWrite, model } after a successful
//              call (for streams, after the last chunk).
// On failure returns { ok: false, status, errorText } and never calls onUsage, so nothing is
// charged for a failed call.
//
// Fallback (spec §1, phase 6): when Anthropic is rate-limited, overloaded, erroring (429/5xx)
// or unreachable and ENABLE_GEMINI_FALLBACK is on, the same request is retried once on Gemini:
// `fallbackDeep` for Sonnet routes (Mind, lectures), `fallback` for the rest. The student sees
// the same Spark/Mind answer; the cost log records the Gemini model under the same route.
// A 4xx other than 429 is our request's fault, so it isn't retried; nor is a caller's abort.

import { resolveRoute, trimHistory, ROUTES, DEEP_MODEL } from "./models.js";
import { geminiText } from "./gemini.js";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

export function buildAnthropicBody(route, { system, messages, stream }) {
  const prior = messages.slice(0, -1);
  const last = messages[messages.length - 1];
  const body = {
    model: route.model,
    max_tokens: route.maxTokens,
    messages: [...trimHistory(prior, route.historyTurns ?? 0), last],
  };
  if (system) body.system = [{ type: "text", text: system, cache_control: { type: "ephemeral" } }];
  if (route.thinking === false) body.thinking = { type: "disabled" };
  if (route.effort) body.output_config = { effort: route.effort };
  if (stream) body.stream = true;
  return body;
}

export function usageFrom(u = {}) {
  return {
    in: u.input_tokens || 0,
    out: u.output_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheWrite: u.cache_creation_input_tokens || 0,
  };
}

export function fallbackEnabled() {
  return /^(1|true|on|yes)$/i.test(String(process.env.ENABLE_GEMINI_FALLBACK || "").trim());
}

// Worth retrying elsewhere: rate limit, overload, server error, unreachable.
export const retryable = (status) => status === 429 || status >= 500;

export async function callModel(routeKey, { system, messages, uid, stream = false, deep = false, signal, onUsage } = {}) {
  void uid; // per-student cost logging arrives in phase 3
  const route = resolveRoute(routeKey, { deep });
  if (route.provider !== "anthropic") throw new Error(`Route ${routeKey} (${route.provider}) is not wired up yet`);
  if (!Array.isArray(messages) || !messages.length) throw new Error("callModel needs at least one message");

  const trimmed = [...trimHistory(messages.slice(0, -1), route.historyTurns ?? 0), messages[messages.length - 1]];
  const fallback = (status, errorText) => {
    if (!fallbackEnabled() || !retryable(status)) return { ok: false, status, errorText };
    const fb = ROUTES[route.model === DEEP_MODEL ? "fallbackDeep" : "fallback"];
    console.warn(`[ai] ${routeKey}: ${route.model} failed (${status}), trying ${fb.model}`);
    const report = (u) => {
      try {
        return onUsage?.({ ...u, model: fb.model, route: routeKey });
      } catch (e) {
        console.error("[ai] usage callback failed:", e.message);
      }
    };
    return geminiText(fb, { routeKey, system, messages: trimmed, maxTokens: route.maxTokens, stream, signal, report });
  };

  let res;
  try {
    res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(buildAnthropicBody(route, { system, messages, stream })),
    });
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    console.error(`[ai] ${routeKey} request failed:`, e.message);
    return fallback(502, "upstream_unreachable");
  }

  if (!res.ok || (stream && !res.body)) {
    const errorText = await res.text().catch(() => "");
    console.error(`[ai] ${routeKey} ${route.model} returned ${res.status}:`, errorText.slice(0, 300));
    return fallback(res.status || 502, errorText);
  }

  const report = (u) => {
    try {
      return onUsage?.({ ...u, model: route.model, route: routeKey });
    } catch (e) {
      console.error("[ai] usage callback failed:", e.message);
    }
  };

  if (!stream) {
    const data = await res.json();
    // Join text blocks only — a thinking block (Sonnet's adaptive thinking) can come first.
    const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    const usage = usageFrom(data.usage);
    await report(usage);
    return { ok: true, status: 200, text, usage, stopReason: data.stop_reason };
  }

  return { ok: true, status: 200, body: textStream(res.body, report) };
}

// Anthropic SSE → plain UTF-8 answer text, the format /api/ask has always streamed.
function textStream(upstream, report) {
  const reader = upstream.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      let buffer = "";
      let usage = usageFrom();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop();
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;
            let evt;
            try {
              evt = JSON.parse(jsonStr);
            } catch {
              continue; // partial line
            }
            if (evt.type === "content_block_delta" && evt.delta?.type === "text_delta") {
              controller.enqueue(encoder.encode(evt.delta.text));
            } else if (evt.type === "message_start") {
              usage = usageFrom(evt.message?.usage);
            } else if (evt.type === "message_delta" && evt.usage) {
              // message_delta usage is cumulative; keep start-time input counts if absent.
              const d = evt.usage;
              usage = {
                in: d.input_tokens ?? usage.in,
                out: d.output_tokens ?? usage.out,
                cacheRead: d.cache_read_input_tokens ?? usage.cacheRead,
                cacheWrite: d.cache_creation_input_tokens ?? usage.cacheWrite,
              };
            }
          }
        }
      } catch (e) {
        console.error("[ai] stream interrupted:", e.message);
        controller.error(e);
        return;
      }
      controller.close();
      await report(usage);
    },
    cancel(reason) {
      reader.cancel(reason).catch(() => {});
    },
  });
}
