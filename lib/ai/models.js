// One routing table for every AI feature (AI_COST_PLAN_SPEC.md §1). Server-only: model IDs and
// provider names live here and in /api, never in src/ (spec §1A rule 4).
//
// Fields:
//   maxTokens    — output cap. It's a ceiling, not a charge: billing follows what's generated.
//   historyTurns — how many prior chat messages to send (spec §3.2).
//   thinking     — false turns extended thinking off. Haiku 5.5 thinks by default; the
//                  Haiku 4.5 it replaces never did, and every response parser here expects
//                  plain text, so the Haiku routes keep today's behaviour. Sonnet 5 already
//                  ran adaptive thinking, so the Sonnet routes leave the default.
//   effort       — optional output_config.effort override; unset = the model's default.

export const FAST_MODEL = "claude-haiku-5-5";
export const DEEP_MODEL = "claude-sonnet-5-5";
// Earlier chat messages sent with each question (Doubt Desk memory, voice calls, Viva):
// 20 = the last 10 questions and 10 answers. Must match HISTORY_TURNS in src/App.jsx.
export const HISTORY_TURNS = 20;

export const ROUTES = {
  fastDoubt:   { provider: "anthropic", model: FAST_MODEL, maxTokens: 1000, historyTurns: HISTORY_TURNS, thinking: false },
  deepDoubt:   { provider: "anthropic", model: DEEP_MODEL, maxTokens: 2000, historyTurns: HISTORY_TURNS },
  kanglish:    { provider: "anthropic", model: FAST_MODEL, maxTokens: 1000, historyTurns: HISTORY_TURNS, thinking: false, promptVariant: "kanglish" },
  mockTest:    { provider: "anthropic", model: FAST_MODEL, maxTokens: 5000, thinking: false },
  // Spec says 2500; a 21-day plan runs ~2.3k tokens, so 2500 would cut the last days off.
  studyPlan:   { provider: "anthropic", model: FAST_MODEL, maxTokens: 3500, thinking: false },
  // Study diagrams (Doubt Desk "Draw"): imageCheck turns the student's request into a diagram
  // brief, or refuses anything that isn't study material; studyImage draws it.
  imageCheck:  { provider: "anthropic", model: FAST_MODEL, maxTokens: 1000, thinking: false },
  // Nano Banana 2.1: same price per image as 3.1 Flash-Lite Image, but it thinks first, so its
  // labels point at the right parts (tested 2026-12-08); takes ~30 s.
  studyImage:  { provider: "google", model: "gemini-nano-banana-2.1" },
  // "Exact" study diagrams (rays, circuits, graphs, flowcharts) written as SVG code. The strong
  // model gets the geometry right where the fast one didn't (tested 2026-12-21); ~3k tokens.
  studySvg:    { provider: "anthropic", model: DEEP_MODEL, maxTokens: 12000 },
  vivaGrade:   { provider: "anthropic", model: FAST_MODEL, maxTokens: 600, historyTurns: HISTORY_TURNS, thinking: false },
  assistant:   { provider: "anthropic", model: FAST_MODEL, maxTokens: 700, thinking: false },
  // Interim until the content bank (spec §6, phase 4) replaces per-request generation.
  pyq:             { provider: "anthropic", model: FAST_MODEL, maxTokens: 6000, thinking: false },
  importantTopics: { provider: "anthropic", model: FAST_MODEL, maxTokens: 3200, thinking: false },
  // gemini-2.5-flash-lite is closed to new API keys; 3.1 Flash-Lite is its successor.
  vivaListen:  { provider: "google", model: "gemini-3.1-flash-lite", input: "audio" },
  speak:       { provider: "google", model: "gemini-2.5-flash-preview-tts" },
  // Used only when Anthropic fails (429, 5xx, unreachable) and ENABLE_GEMINI_FALLBACK is on;
  // the failed route's own maxTokens apply. Spec named gemini-2.5-flash-lite / gemini-2.5-pro,
  // both closed to new API keys; these are their successors.
  fallback:    { provider: "google", model: "gemini-3.1-flash-lite", thinkingBudget: 0 },
  fallbackDeep:{ provider: "google", model: "gemini-3.1-pro-preview", thinkingLevel: "low", thinkingHeadroom: 2048 },
};

// Resolve a route, optionally on the deep model. Until phase 2 replaces the client's
// haiku/sonnet picker with Spark/Mind, a "sonnet" request on a non-doubt feature keeps that
// feature's caps but runs on Sonnet 5.5 — the same choice the student gets today.
export function resolveRoute(routeKey, { deep = false } = {}) {
  const route = ROUTES[routeKey];
  if (!route) throw new Error(`Unknown AI route: ${routeKey}`);
  if (!deep || route.model === DEEP_MODEL) return { key: routeKey, ...route };
  const { thinking: _off, ...rest } = route; // Sonnet 5.5 rejects thinking:disabled
  return { key: routeKey, ...rest, model: DEEP_MODEL };
}

// Last `turns` messages, starting on a user turn (the API requires messages[0] be "user").
export function trimHistory(history, turns) {
  if (!Array.isArray(history)) return [];
  const clean = history.filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content);
  let out = turns == null ? clean : clean.slice(-turns);
  while (out.length && out[0].role !== "user") out = out.slice(1);
  return out;
}
