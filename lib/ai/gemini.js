// Google Gemini over plain fetch (edge-safe), for the iBuddie Voice listening route (spec §1):
// Voice Viva sends the student's recorded answer here to be written down. Server-only; the
// student never sees the provider. Phase 6 adds the text fallbacks.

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
