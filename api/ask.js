// Runs on Vercel's Edge Runtime for real streaming support
import {
  GUEST_LIMIT_CODE,
  GUEST_LIMIT_TITLE,
  GUEST_LIMIT_SUBTITLE,
  GUEST_REMAINING_HEADER,
} from "../lib/guestQuota.js";
import { callModel } from "../lib/ai/callModel.js";
import { gate, json, busy, fetchNcert } from "../lib/ai/gate.js";
import { formatSections, NCERT_INSTRUCTION, NCERT_SUBJECTS } from "../lib/ncert.js";
import { transcribe, AUDIO_MIME_TYPES } from "../lib/ai/gemini.js";
import { MAX_QUESTION_CHARS, UNMETERED } from "../lib/usage.js";

export const config = { runtime: "edge" };

// Student-facing modes (AI_COST_PLAN_SPEC.md §1A). The browser only ever sends these; the
// old keys are accepted from app versions still cached in a student's browser. iBuddie Lite
// (the self-hosted model) was retired: "lite" requests are answered by Spark.
const MODES = {
  spark: { route: "fastDoubt", feature: "fastDoubt" },
  mind: { route: "deepDoubt", feature: "deepDoubt" },
};
const LEGACY_MODE = { haiku: "spark", sonnet: "mind", ibuddie: "spark", lite: "spark" };
const MAX_SYSTEM_CHARS = 12000;
const MAX_IMAGE_CHARS = 2_800_000; // base64 of a ~2 MB image; the app sends ≤1024 px JPEGs
const MAX_AUDIO_CHARS = 2_800_000; // base64 of ~60 s of 16 kHz mono WAV, the most the app records

export default async function handler(req, context) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const body = await req.json().catch(() => ({}));
  const { systemPrompt = "", image, audio, kind, subject } = body;
  const history = cleanHistory(body.history);
  let { question = "" } = body;
  const modeKey = MODES[body.mode] ? body.mode : LEGACY_MODE[body.mode] || LEGACY_MODE[body.model] || "spark";
  const mode = MODES[modeKey];

  // The viva's closing feedback sends the whole transcript, so it gets more room.
  const maxQuestion = kind === "vivaFinish" ? 3 * MAX_QUESTION_CHARS : MAX_QUESTION_CHARS;
  if (typeof question !== "string" || question.length > maxQuestion) {
    return json({ error: "too_long", message: `Please keep your question under ${MAX_QUESTION_CHARS.toLocaleString("en-IN")} characters.` }, 413);
  }
  if (typeof systemPrompt !== "string" || systemPrompt.length > MAX_SYSTEM_CHARS) return json({ error: "bad_request" }, 400);
  if (image && (typeof image.data !== "string" || image.data.length > MAX_IMAGE_CHARS)) {
    return json({ error: "image_too_large", message: "That photo is too large. Please try a smaller one." }, 413);
  }

  // Voice Viva (spec §4): every turn needs a viva left this month, but a session counts once,
  // when its closing feedback is written ("vivaFinish").
  const viva = kind === "vivaTurn" || kind === "vivaFinish";
  const feature = viva ? "viva" : mode.feature;

  // A Viva turn may send the student's recorded answer instead of text: iBuddie Voice writes
  // it down (vivaListen), then it's graded like a typed answer — one request, one gate check.
  if (audio != null) {
    if (kind !== "vivaTurn" || feature !== "viva") return json({ error: "bad_request" }, 400);
    if (!AUDIO_MIME_TYPES.includes(audio.mimeType) || typeof audio.data !== "string" || !audio.data) return json({ error: "bad_request" }, 400);
    if (audio.data.length > MAX_AUDIO_CHARS) {
      return json({ error: "audio_too_large", message: "That answer was too long. Please keep each answer under a minute." }, 413);
    }
  }

  // Verifies the student's ID token, refuses over-limit / too-fast requests before any AI
  // tokens are spent, and handles guests' lifetime allowance.
  const t0 = Date.now();
  // NCERT grounding (lib/ncert.js), switched on with NCERT_GROUNDING. Looked up alongside the
  // allowance check so it adds no wait of its own; skipped for viva turns and photo-only doubts.
  const ncertOn = /^(1|true|on|yes)$/i.test(String(process.env.NCERT_GROUNDING || "").trim());
  const wantNcert = ncertOn && !viva && NCERT_SUBJECTS.includes(subject) && question.trim().length >= 8 && Boolean(req.headers.get("authorization"));
  const ncertLookup = wantNcert ? fetchNcert(req, { question, subject }) : Promise.resolve([]);
  const g = await gate(req, feature, context);
  if (g.response) return g.response;
  const gateMs = Date.now() - t0;
  const ncert = await ncertLookup;
  const ncertMs = Date.now() - t0;

  let transcript = null;
  if (audio != null) {
    const heard = await transcribe(audio);
    if (!heard.ok) return busy(heard.status);
    g.logUsage(heard.usage);
    transcript = heard.text.slice(0, MAX_QUESTION_CHARS);
    // Nothing was said: the app just listens again. Viva turns are never counted.
    if (!transcript) return json({ transcript: "", heard: false });
    question = transcript;
  }

  // Viva runs on the vivaGrade route (Haiku, spec §1) whatever mode is picked. Every call's
  // tokens go to the cost log (spec §7) once the answer has streamed.
  // Over the plan's monthly cost cap, a Mind doubt is answered by Spark (lib/usage.js decide).
  const route = viva ? "vivaGrade" : g.downgrade === "fastDoubt" ? "fastDoubt" : mode.route;
  const t1 = Date.now();
  const reference = formatSections(ncert);
  const response = await streamFromClaude(
    route,
    reference ? `${reference}\n\nStudent's doubt:\n${question}` : question,
    wantNcert ? `${systemPrompt}\n\n${NCERT_INSTRUCTION}` : systemPrompt,
    image,
    history,
    g.logUsage
  );
  // Time to the AI's response headers (its answer is streaming from here on). Visible in the
  // browser's Network tab, so the wait can be measured on real doubts.
  const timing = `gate;dur=${gateMs}, ncert;dur=${ncertMs};desc="${ncert.length} sections", model;dur=${Date.now() - t1}`;

  // Nothing is counted until this point, so a failed AI request is free.
  if (!response.ok) return busy(response.status);
  if (kind === "vivaTurn") {
    if (transcript == null) return response;
    const headers = new Headers(response.headers);
    headers.set("X-Transcript", encodeURIComponent(transcript));
    headers.set("Server-Timing", timing);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }

  const headers = new Headers(response.headers);
  headers.set("Server-Timing", timing);
  if (g.guest) {
    // A guest's last free question is decided by the commit, so wait for it.
    const spent = await g.commit();
    // Lost a race with a question sent at the same moment — the last one is already spent.
    if (!spent.granted) {
      response.body?.cancel().catch(() => {});
      return json({ error: GUEST_LIMIT_CODE, title: GUEST_LIMIT_TITLE, subtitle: GUEST_LIMIT_SUBTITLE, remaining: 0 }, 403);
    }
    headers.set(GUEST_REMAINING_HEADER, String(spent.remaining ?? 0));
  } else {
    // Signed-in students: the answer starts streaming now and the use is recorded alongside
    // it, instead of the student waiting for a second round trip to /api/usage first. commit()
    // never throws, and a failed commit already served the answer (see lib/ai/gate.js).
    const committing = g.commit();
    if (context?.waitUntil) context.waitUntil(committing);
  }
  if (!g.guest && feature !== UNMETERED && typeof g.remaining === "number") {
    headers.set("X-Usage-Remaining", String(Math.max(0, g.remaining - 1)));
    headers.set("X-Usage-Feature", g.charge || feature);
  }
  // Re-wrapped rather than mutated so the streaming body passes through untouched.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Earlier turns of the chat (Doubt Desk memory, the Viva transcript). Only plain-text
// user/assistant turns, the last MAX_HISTORY of them, each cut to MAX_QUESTION_CHARS, so
// memory can't be used to send a huge prompt. callModel then keeps the route's historyTurns.
const MAX_HISTORY = 24;
export function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-MAX_HISTORY)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_QUESTION_CHARS) }));
}

// ---- Haiku / Sonnet tiers: Claude, via the routing layer (lib/ai) ----
// `history` is optional — an array of prior { role: "user"|"assistant", content } turns from
// a multi-turn session (e.g. Voice Viva mode's running oral-exam transcript). callModel trims
// it to the route's last 6 turns. Every other caller omits it.
async function streamFromClaude(routeKey, question, systemPrompt, image, history, onUsage) {
  const content = image
    ? [
        { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
        { type: "text", text: question },
      ]
    : question;

  const result = await callModel(routeKey, {
    system: systemPrompt,
    messages: [...(Array.isArray(history) ? history : []), { role: "user", content }],
    stream: true,
    onUsage,
  });

  if (!result.ok) return new Response(result.errorText, { status: result.status });
  return new Response(result.body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
