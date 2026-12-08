// Runs on Vercel's Edge Runtime for real streaming support
import {
  GUEST_LIMIT_CODE,
  GUEST_LIMIT_TITLE,
  GUEST_LIMIT_SUBTITLE,
  GUEST_REMAINING_HEADER,
} from "../lib/guestQuota.js";
import { callModel } from "../lib/ai/callModel.js";
import { gate, json, busy } from "../lib/ai/gate.js";
import { transcribe, AUDIO_MIME_TYPES } from "../lib/ai/gemini.js";
import { MAX_QUESTION_CHARS, UNMETERED } from "../lib/usage.js";

export const config = { runtime: "edge" };

// Student-facing modes (AI_COST_PLAN_SPEC.md §1A). The browser only ever sends these; the
// old model keys are accepted from app versions still cached in a student's browser.
const MODES = {
  spark: { route: "fastDoubt", feature: "fastDoubt" },
  mind: { route: "deepDoubt", feature: "deepDoubt" },
  lite: { route: null, feature: UNMETERED },
};
const LEGACY_MODE = { haiku: "spark", sonnet: "mind", ibuddie: "lite" };
const MAX_SYSTEM_CHARS = 12000;
const MAX_IMAGE_CHARS = 2_800_000; // base64 of a ~2 MB image; the app sends ≤1024 px JPEGs
const MAX_AUDIO_CHARS = 2_800_000; // base64 of ~60 s of 16 kHz mono WAV, the most the app records

export default async function handler(req, context) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const body = await req.json().catch(() => ({}));
  const { systemPrompt = "", image, audio, history, kind } = body;
  let { question = "" } = body;
  const modeKey = MODES[body.mode] ? body.mode : LEGACY_MODE[body.model] || "spark";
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
  const feature = viva && modeKey !== "lite" ? "viva" : mode.feature;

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
  const g = await gate(req, feature, context);
  if (g.response) return g.response;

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
  const route = mode.route && viva ? "vivaGrade" : mode.route;
  const response = route
    ? await streamFromClaude(route, question, systemPrompt, image, history, g.logUsage)
    : await streamFromOllama(question, systemPrompt, (u) => g.logUsage({ ...u, model: "ollama", route: "lite" }));

  // Nothing is counted until this point, so a failed AI request is free.
  if (!response.ok) return busy(response.status);
  if (kind === "vivaTurn") {
    if (transcript == null) return response;
    const headers = new Headers(response.headers);
    headers.set("X-Transcript", encodeURIComponent(transcript));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }

  const spent = await g.commit();
  const headers = new Headers(response.headers);
  if (g.guest) {
    // Lost a race with a question sent at the same moment — the last one is already spent.
    if (!spent.granted) {
      response.body?.cancel().catch(() => {});
      return json({ error: GUEST_LIMIT_CODE, title: GUEST_LIMIT_TITLE, subtitle: GUEST_LIMIT_SUBTITLE, remaining: 0 }, 403);
    }
    headers.set(GUEST_REMAINING_HEADER, String(spent.remaining ?? 0));
  } else if (feature !== UNMETERED && typeof g.remaining === "number") {
    headers.set("X-Usage-Remaining", String(Math.max(0, g.remaining - 1)));
    headers.set("X-Usage-Feature", g.charge || feature);
  }
  // Re-wrapped rather than mutated so the streaming body passes through untouched.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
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

// ---- iBuddie Local AI: Ollama + Qwen2.5-3B ----
// OLLAMA_SERVER_URL / OLLAMA_AUTH_TOKEN point this at the always-on Oracle Cloud VM in
// production. Left unset, it falls back to 127.0.0.1 for local `vercel dev` testing
// against Ollama running on this same machine, same as before.
async function streamFromOllama(question, systemPrompt, onUsage) {
  const baseUrl = process.env.OLLAMA_SERVER_URL || "http://127.0.0.1:11434";
  const authToken = process.env.OLLAMA_AUTH_TOKEN; // only needed once a remote server is in front of nginx's auth check

  const ollamaRes = await fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({
      model: "ibuddie",
      system: systemPrompt,
      prompt: question,
      stream: true,
      options: {
        temperature: 0.25,
        top_p: 0.9,
        num_ctx: 8192,
      },
    }),
  });

  if (!ollamaRes.ok || !ollamaRes.body) {
    const errText = await ollamaRes.text();

    return new Response(
      JSON.stringify({
        error: "Ollama request failed",
        details: errText,
      }),
      {
        status: ollamaRes.status,
        headers: {
          "Content-Type": "application/json",
        },
      }
    );
  }

  const reader = ollamaRes.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";

      try {
        while (true) {
          const { done, value } = await reader.read();

          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.trim()) continue;

            try {
              const data = JSON.parse(line);

              if (data.response) {
                // Strip markdown bold markers -- the fine-tuned iBuddie model writes
                // **Concept:**-style section headers, but the chat UI renders plain text
                // (no markdown), and the shared parseReply() parser expects a bare
                // "TOPIC:"/"DIFFICULTY:" prefix with no asterisks in front of it.
                const cleaned = data.response.replace(/\*\*/g, "");
                if (cleaned) {
                  controller.enqueue(encoder.encode(cleaned));
                }
              }

              if (data.done) {
                break;
              }
            } catch {
              // Ignore incomplete JSON chunks
            }
          }
        }

        controller.close();
        await onUsage?.({ in: 0, out: 0 }); // self-hosted: counted as a question, no token cost
      } catch (error) {
        controller.error(error);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}