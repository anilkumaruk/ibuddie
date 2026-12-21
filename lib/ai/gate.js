// Edge-side half of the AI allowance: every /api AI function calls gate() before spending
// tokens and gate's commit() only after the model call succeeded (AI_COST_PLAN_SPEC.md §0.6).
// The counting itself lives in /api/usage (Node, firebase-admin) — see lib/usage.js.
//
// Errors students see never name a model or provider (spec §1A rule 5).
//
// It also carries the cost log (spec §7): pass g.logUsage as callModel's onUsage and every
// model call's tokens go to /api/usage "log" after the response, without delaying it.

import { USAGE_KEY_HEADER, USAGE_KEY_PREFIX } from "../guestQuota.js";

export const BUSY_MESSAGE = "iBuddie is busy, try again in a moment.";

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

export function busy(status = 503) {
  return json({ error: "busy", message: BUSY_MESSAGE }, status >= 500 || status === 429 ? status : 503);
}

function usageEndpoint(req) {
  let origin = "";
  try {
    origin = new URL(req.url).origin;
  } catch {
    origin = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "";
  }
  return `${origin}/api/usage`;
}

// sha256(prefix + ANTHROPIC_API_KEY): proves a cost report came from this server.
async function usageKey() {
  const data = new TextEncoder().encode(USAGE_KEY_PREFIX + process.env.ANTHROPIC_API_KEY);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function post(req, authorization, body, extraHeaders = {}) {
  const res = await fetch(usageEndpoint(req), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: authorization, ...extraHeaders },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// Server-to-server POST to another /api route with the usage key (e.g. /api/bank "save").
// Fire-and-forget: never throws, never delays the answer.
export function reportToServer(req, route, body, context) {
  if (!process.env.ANTHROPIC_API_KEY) return;
  const p = (async () => {
    const url = usageEndpoint(req).replace(/\/api\/usage$/, `/api/${route}`);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", [USAGE_KEY_HEADER]: await usageKey() },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.error(`[gate] ${route} report returned`, res.status);
  })().catch((e) => console.error(`[gate] ${route} report failed:`, e.message));
  context?.waitUntil?.(p);
}

// NCERT sections for a doubt (lib/ncert.js), fetched from /api/ncert. Never throws: on any
// failure or after `timeoutMs` it resolves to [] and the doubt is answered without them.
export async function fetchNcert(req, { question, subject }, timeoutMs = 2500) {
  if (!process.env.ANTHROPIC_API_KEY) return [];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = usageEndpoint(req).replace(/\/api\/usage$/, "/api/ncert");
    const res = await fetch(url, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", [USAGE_KEY_HEADER]: await usageKey() },
      body: JSON.stringify({ question, subject }),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data.sections) ? data.sections : [];
  } catch (e) {
    if (e?.name !== "AbortError") console.error("[gate] ncert lookup failed:", e.message);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// → { response } to return as-is (not signed in, over the limit, too fast, gate down), or
//   { guest, remaining, commit } where commit() records the use and resolves to
//   { granted, remaining } (granted false only when a guest lost a race for their last question).
// `context` is the edge handler's second argument; its waitUntil keeps the cost log alive
// after the response has gone out.
export async function gate(req, feature, context) {
  const authorization = req.headers.get("authorization");
  if (!authorization) return { response: json({ error: "auth_required" }, 401) };

  let check;
  try {
    check = await post(req, authorization, { action: "check", feature });
  } catch (e) {
    console.error("[gate] usage unreachable:", e.message);
    return { response: busy(503) };
  }
  if (check.status === 401) return { response: json({ error: "auth_required" }, 401) };
  if (check.status === 429 || check.status === 403) return { response: json(check.data, check.status) };
  if (check.status !== 200) {
    console.error("[gate] usage check returned", check.status);
    return { response: busy(503) };
  }

  const { charge, guest, plan } = check.data;
  return {
    guest: Boolean(guest),
    uid: check.data.uid || null,
    charge: charge || null,
    remaining: check.data.remaining,
    downgrade: check.data.downgrade || null,
    // callModel's onUsage: { in, out, cacheRead, cacheWrite, model, route }. Never throws,
    // never delays the answer.
    logUsage(u) {
      if (!process.env.ANTHROPIC_API_KEY || !u?.model) return;
      const p = (async () => {
        const r = await post(
          req,
          authorization,
          { action: "log", plan: guest ? "guest" : plan, route: u.route, model: u.model, tokens: { in: u.in, out: u.out, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite, audioIn: u.audioIn } },
          { [USAGE_KEY_HEADER]: await usageKey() }
        );
        if (r.status !== 200) console.error("[gate] cost log returned", r.status);
      })().catch((e) => console.error("[gate] cost log failed:", e.message));
      context?.waitUntil?.(p);
    },
    async commit() {
      if (!charge) return { granted: true };
      try {
        const r = await post(req, authorization, { action: "commit", charge });
        if (r.status !== 200) {
          // The answer is already paid for — serve it rather than punish the student for our
          // bookkeeping failing.
          console.error("[gate] usage commit returned", r.status);
          return { granted: true };
        }
        return r.data;
      } catch (e) {
        console.error("[gate] usage commit failed:", e.message);
        return { granted: true };
      }
    },
  };
}
