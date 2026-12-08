// Google Gemini over plain fetch (edge-safe), server-only; the student never sees the provider.
//   - transcribe(): the iBuddie Voice listening route (spec §1). Voice Viva sends the
//     student's recorded answer here to be written down.
//   - geminiText(): the text fallback callModel uses when Anthropic fails (spec §1, phase 6).

import { ROUTES } from "./models.js";

const BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export const AUDIO_MIME_TYPES = ["audio/wav"];

export const NO_SPEECH = "[no speech]";

const TRANSCRIBE_PROMPT = `Write down exactly what the student says in this recording. It is a spoken answer in an oral exam.
They may speak English, Kannada, or a mix (Kanglish): write English words in English and Kannada words in Kannada script.
Keep technical terms, numbers and units as spoken. Do not answer, correct or comment on anything.
Never guess or invent words: if the recording is silent, only noise, or you can't make out any words, output exactly ${NO_SPEECH}
Otherwise output only the transcript.`;

// usageMetadata → the cost log's token shape. Audio input is priced separately (spec §7).
export function geminiUsage(meta = {}) {
  const details = Array.isArray(meta.promptTokensDetails) ? meta.promptTokensDetails : [];
  const audioIn = details.filter((d) => d.modality === "AUDIO").reduce((n, d) => n + (d.tokenCount || 0), 0);
  const prompt = meta.promptTokenCount || 0;
  return {
    in: Math.max(0, prompt - audioIn - (meta.cachedContentTokenCount || 0)),
    audioIn,
    cacheRead: meta.cachedContentTokenCount || 0,
    out: (meta.candidatesTokenCount || 0) + (meta.thoughtsTokenCount || 0),
  };
}

// audio: { data: base64, mimeType } → { ok, text, usage } | { ok: false, status }
export async function transcribe(audio, { signal } = {}) {
  const route = ROUTES.vivaListen;
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.error("[ai] GEMINI_API_KEY isn't set");
    return { ok: false, status: 503 };
  }
  let res;
  try {
    res = await fetch(`${BASE}/${route.model}:generateContent`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: TRANSCRIBE_PROMPT }, { inline_data: { mime_type: audio.mimeType, data: audio.data } }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 1024, thinkingConfig: { thinkingBudget: 0 } },
      }),
    });
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    console.error("[ai] vivaListen request failed:", e.message);
    return { ok: false, status: 502 };
  }
  if (!res.ok) {
    console.error(`[ai] vivaListen ${route.model} returned ${res.status}:`, (await res.text().catch(() => "")).slice(0, 300));
    return { ok: false, status: res.status };
  }
  const body = await res.json().catch(() => ({}));
  let text = (body.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
  if (text.toLowerCase().includes(NO_SPEECH)) text = ""; // nothing said: the app listens again
  return { ok: true, text, usage: { ...geminiUsage(body.usageMetadata), model: route.model, route: "vivaListen" } };
}

// ---- text: the fallback when Anthropic fails (lib/ai/callModel.js) ----------------------

// Anthropic-shaped messages → Gemini contents. Images ({type:"image", source}) become
// inline_data; assistant turns are "model".
export function geminiContents(messages) {
  return messages.map((m) => {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : Array.isArray(m.content) ? m.content : [];
    const parts = blocks
      .map((b) => (b.type === "image" && b.source?.data ? { inline_data: { mime_type: b.source.media_type, data: b.source.data } } : b.type === "text" && b.text ? { text: b.text } : null))
      .filter(Boolean);
    return { role: m.role === "assistant" ? "model" : "user", parts: parts.length ? parts : [{ text: " " }] };
  });
}

// Answer text only: thought summaries (thought: true) are dropped.
function answerText(chunk) {
  return (chunk?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
}

// The app shows answers as plain text and Gemini defaults to LaTeX ($\\frac{1}{2}$), so the
// fallback is told what the primary model already does on its own.
export const PLAIN_MATHS = "Write all maths in plain text with Unicode symbols (x², √, π, ×, ÷, ½, Δ, θ, →); never use LaTeX, $ signs or \\frac.";

export function geminiBody(fb, { system, messages, maxTokens }) {
  const thinkingConfig = fb.thinkingLevel ? { thinkingLevel: fb.thinkingLevel } : { thinkingBudget: fb.thinkingBudget ?? 0 };
  const body = {
    contents: geminiContents(messages),
    // Thinking tokens count against maxOutputTokens, so a thinking model gets headroom on top.
    generationConfig: { maxOutputTokens: maxTokens + (fb.thinkingHeadroom || 0), thinkingConfig },
  };
  body.systemInstruction = { parts: [{ text: system ? `${system}\n\n${PLAIN_MATHS}` : PLAIN_MATHS }] };
  return body;
}

// fb: the fallback route ({ model, thinkingBudget | thinkingLevel, thinkingHeadroom }).
// Same contract as callModel: streaming → { ok, status, body } (plain answer text); otherwise
// { ok, status, text, usage }; failure → { ok: false, status, errorText }. report(usage) runs
// once after a success.
export async function geminiText(fb, { routeKey, system, messages, maxTokens, stream, signal, report }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { ok: false, status: 503, errorText: "no_key" };
  let res;
  try {
    res = await fetch(`${BASE}/${fb.model}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(geminiBody(fb, { system, messages, maxTokens })),
    });
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    console.error(`[ai] ${routeKey} fallback ${fb.model} request failed:`, e.message);
    return { ok: false, status: 502, errorText: "upstream_unreachable" };
  }
  if (!res.ok || (stream && !res.body)) {
    const errorText = await res.text().catch(() => "");
    console.error(`[ai] ${routeKey} fallback ${fb.model} returned ${res.status}:`, errorText.slice(0, 300));
    return { ok: false, status: res.status || 502, errorText };
  }

  if (!stream) {
    const data = await res.json().catch(() => ({}));
    const usage = geminiUsage(data.usageMetadata);
    await report(usage);
    return { ok: true, status: 200, text: answerText(data), usage, stopReason: data.candidates?.[0]?.finishReason };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  return {
    ok: true,
    status: 200,
    body: new ReadableStream({
      async start(controller) {
        let buffer = "";
        let meta = {};
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop();
            for (const line of lines) {
              if (!line.startsWith("data: ")) continue;
              let chunk;
              try {
                chunk = JSON.parse(line.slice(6));
              } catch {
                continue;
              }
              const t = answerText(chunk);
              if (t) controller.enqueue(encoder.encode(t));
              if (chunk.usageMetadata) meta = chunk.usageMetadata; // cumulative: the last one counts
            }
          }
        } catch (e) {
          console.error("[ai] fallback stream interrupted:", e.message);
          controller.error(e);
          return;
        }
        controller.close();
        await report(geminiUsage(meta));
      },
      cancel(reason) {
        reader.cancel(reason).catch(() => {});
      },
    }),
  };
}
