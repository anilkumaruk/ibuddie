// What each model call costs (AI_COST_PLAN_SPEC.md §7). Server-only: model IDs live here and
// in lib/ai/models.js, never in src/ code that ships to students (spec §1A rule 4).
//
// USD per 1M tokens. Anthropic cache writes cost 1.25× the input price. `audioIn` is Gemini
// audio input (25 tokens per second of audio).
export const PRICES = {
  "claude-haiku-5-5": { in: 0.1, cacheRead: 0.01, out: 0.5 },
  "claude-sonnet-5-5": { in: 2, cacheRead: 0.1, out: 10 },
  "claude-sonnet-5-5:batch": { in: 1, cacheRead: 0.05, out: 5 },
  "gemini-2.5-flash-lite": { in: 0.1, cacheRead: 0.01, out: 0.4, audioIn: 0.3 },
  "gemini-3.1-flash-lite": { in: 0.25, out: 1.5, audioIn: 0.5 },
  "gemini-2.5-pro": { in: 1.25, cacheRead: 0.125, out: 10 },
  "gemini-3.1-pro-preview": { in: 2, cacheRead: 0.2, out: 12 }, // thinking tokens bill as output
  "gemini-2.5-flash-preview-tts": { in: 0.5, out: 10 },
  // Image output tokens: a 1K image is 1,120 tokens ≈ $0.034. Its thinking tokens are logged
  // at the same rate, so the cost log errs high (~$0.04–0.07 an image).
  "gemini-nano-banana-2.1": { in: 0.5, out: 30 },
  // Off-peak; peak is double. Only the local content script uses it.
  "deepseek-v4-pro": { in: 0.66, cacheRead: 0.022, out: 1.98 },
  // iBuddie Lite runs on our own server: no per-token bill.
  ollama: { in: 0, out: 0 },
};
export const CACHE_WRITE_MULTIPLIER = 1.25;

// ₹ per US$ all-in: ₹94.85 × 1.035 card forex × 1.18 GST on foreign API bills (spec §5).
export const FX_INR = 115.84;

// tokens: { in (uncached input), out, cacheRead, cacheWrite, audioIn }
export function callCostUsd(model, tokens = {}) {
  const p = PRICES[model];
  if (!p) return 0;
  const n = (k) => Math.max(0, Number(tokens[k]) || 0);
  return (
    n("in") * p.in +
    n("cacheRead") * (p.cacheRead ?? p.in) +
    n("cacheWrite") * p.in * CACHE_WRITE_MULTIPLIER +
    n("audioIn") * (p.audioIn ?? p.in) +
    n("out") * p.out
  ) / 1e6;
}

export function callCostInr(model, tokens) {
  return callCostUsd(model, tokens) * FX_INR;
}
