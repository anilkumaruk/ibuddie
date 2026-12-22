// Study diagrams for the Doubt Desk (lib/studyImage.js). plan.limits.image per month, counted
// only when a new diagram is made — a refused request or a library diagram is free, and a
// student with none left (Free included) can still get diagrams already in the library.
//
//   POST /api/image { prompt, subject?, exam?, context? }
//     → 200, streamed: spaces while it draws (~30 s; an edge function must send something
//       within 25 s), then { ref: "studyImages/<uid>/<id>.jpg", url, title } or
//       { error: "busy", message } if drawing failed (not counted)
//     → 200 { ref: "diagramLibrary/<key>.svg", url, title, saved: true }  (from the library)
//     → 422 { error: "not_study", message }   (refused: not study material, not counted)
//     → 429 { …LIMIT_REACHED, libraryMiss: true }  no diagrams left and not in the library
//     → 429 / 403 / 401 from the allowance gate, 503 when busy
//   GET  /api/image?ref=studyImages/…  → 302 to a short-lived R2 URL (how the chat shows it)
//
// Images live in R2, never in Firestore (a picture is ~1 MB, a chat document's limit).

import { callModel } from "../lib/ai/callModel.js";
import { gate, busy, json } from "../lib/ai/gate.js";
import { UNMETERED } from "../lib/usage.js";
import { ROUTES } from "../lib/ai/models.js";
import { geminiUsage } from "../lib/ai/gemini.js";
import { r2Put, r2SignedGet, r2Exists } from "../lib/r2.js";
import {
  CHECK_SYSTEM, checkPrompt, parseCheck, drawPrompt, imageFromReply, MIN_PROMPT, MAX_PROMPT, IMAGE_KEY, EXT,
  SVG_SYSTEM, svgPrompt, svgFromText, LIBRARY_EXTS, libraryRef,
} from "../lib/studyImage.js";

export const config = { runtime: "edge" };

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/models";
const VIEW_SECONDS = 3600;

export default async function handler(req, context) {
  if (req.method === "GET") return view(req);
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const body = await req.json().catch(() => ({}));
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (prompt.length < MIN_PROMPT) return json({ error: "bad_request", message: "Tell iBuddie what to draw." }, 400);
  if (prompt.length > MAX_PROMPT) return json({ error: "too_long", message: `Please keep it under ${MAX_PROMPT} characters.` }, 413);
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

  // Out of diagrams (or none on this plan, like Free): still allowed to get one that's already
  // in the library, for free. `libraryOnly` is the refusal to send if it isn't there.
  let g = await gate(req, "image", context);
  let libraryOnly = null;
  if (g.response) {
    if (g.response.status !== 429) return g.response;
    const refusal = await g.response.clone().json().catch(() => null);
    if (refusal?.code !== "LIMIT_REACHED") return g.response;
    const open = await gate(req, UNMETERED, context);
    if (open.response || open.guest || !open.uid) return g.response;
    libraryOnly = refusal;
    g = open;
  }
  if (!g.uid) return busy(503);

  // 1. Is it study material, and which kind? (iBuddie Spark; a refusal is free.)
  const check = await callModel("imageCheck", {
    system: CHECK_SYSTEM,
    messages: [{ role: "user", content: checkPrompt({ prompt, subject: str(body.subject, 40), exam: str(body.exam, 20), context: str(body.context, 600) }) }],
    stream: false,
    onUsage: g.logUsage,
  });
  if (!check.ok) return busy(check.status);
  const verdict = parseCheck(check.text);
  if (!verdict.ok) return json({ error: "not_study", message: verdict.reason }, 422);

  // 2. Already drawn for someone? Served from the library, not counted.
  const saved = verdict.key ? await findInLibrary(verdict.key) : null;
  if (saved) return json({ ref: saved, url: await r2SignedGet(saved, VIEW_SECONDS), title: verdict.title, saved: true });
  if (libraryOnly) return json({ ...libraryOnly, libraryMiss: true }, 429);

  // 3–4. Draw it, keep it in R2 (and in the library), then count it — streamed, see the top.
  return keepAlive(async () => {
    let drawn = verdict.kind === "exact" ? await drawSvg(verdict.brief, g.logUsage) : { ok: false };
    if (!drawn.ok) drawn = await draw(verdict.brief, g.logUsage);
    if (!drawn.ok) return { error: "busy", message: BUSY };
    const ext = EXT[drawn.mimeType] || "png";
    const bytes = drawn.bytes || base64ToBytes(drawn.data);
    const ref = `studyImages/${g.uid}/${crypto.randomUUID().replace(/-/g, "")}.${ext}`;
    try {
      await r2Put(ref, bytes, drawn.mimeType);
    } catch (e) {
      console.error("[image] R2 upload failed:", e.message);
      return { error: "busy", message: BUSY };
    }
    if (verdict.key) {
      const shared = r2Put(libraryRef(verdict.key, ext), bytes, drawn.mimeType).catch((e) => console.error("[image] library save failed:", e.message));
      context?.waitUntil?.(shared);
    }
    await g.commit();
    return { ref, url: await r2SignedGet(ref, VIEW_SECONDS), title: verdict.title };
  });
}

// The library copy of `key` in any format, or null.
async function findInLibrary(key) {
  try {
    const hits = await Promise.all(LIBRARY_EXTS.map(async (ext) => ((await r2Exists(libraryRef(key, ext))) ? libraryRef(key, ext) : null)));
    return hits.find(Boolean) || null;
  } catch (e) {
    console.error("[image] library lookup failed:", e.message);
    return null;
  }
}

// "Exact" diagrams: the strong model writes SVG code; cleaned before it's stored.
async function drawSvg(brief, logUsage) {
  const r = await callModel("studySvg", { system: SVG_SYSTEM, messages: [{ role: "user", content: svgPrompt(brief) }], stream: false, onUsage: logUsage });
  if (!r.ok) return { ok: false };
  const svg = svgFromText(r.text);
  if (!svg) {
    console.error("[ai] studySvg returned no usable SVG");
    return { ok: false };
  }
  return { ok: true, bytes: new TextEncoder().encode(svg), mimeType: "image/svg+xml" };
}

const BUSY = "iBuddie couldn't draw that just now. It wasn't counted — please try again in a moment.";

// Sends a space every few seconds until work() resolves, then its JSON (leading spaces are
// valid JSON whitespace).
function keepAlive(work) {
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      ctrl.enqueue(enc.encode(" "));
      const tick = setInterval(() => ctrl.enqueue(enc.encode(" ")), 5000);
      let result;
      try {
        result = await work();
      } catch (e) {
        console.error("[image] failed:", e.message);
        result = { error: "busy", message: BUSY };
      }
      clearInterval(tick);
      ctrl.enqueue(enc.encode(JSON.stringify(result)));
      ctrl.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function draw(brief, logUsage) {
  const route = ROUTES.studyImage;
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    console.error("[ai] GEMINI_API_KEY isn't set");
    return { ok: false, status: 503 };
  }
  let res;
  try {
    res = await fetch(`${GEMINI}/${route.model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: drawPrompt(brief) }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "4:3" } },
      }),
    });
  } catch (e) {
    console.error("[ai] studyImage request failed:", e.message);
    return { ok: false, status: 502 };
  }
  if (!res.ok) {
    console.error(`[ai] studyImage ${route.model} returned ${res.status}:`, (await res.text().catch(() => "")).slice(0, 300));
    return { ok: false, status: res.status >= 500 || res.status === 429 ? res.status : 502 };
  }
  const reply = await res.json().catch(() => ({}));
  logUsage({ ...geminiUsage(reply.usageMetadata), model: route.model, route: "studyImage" });
  const image = imageFromReply(reply);
  if (!image) {
    // Blocked by the model's own safety filter, or no picture came back. Not counted.
    console.error("[ai] studyImage returned no image:", reply.candidates?.[0]?.finishReason || reply.promptFeedback?.blockReason || "unknown");
    return { ok: false, status: 502 };
  }
  return { ok: true, ...image };
}

// The chat stores the ref; each time it's shown, this signs a fresh one-hour link. Refs are
// unguessable (128-bit ids) and only study diagrams are stored, so no sign-in is needed here.
async function view(req) {
  const ref = new URL(req.url).searchParams.get("ref") || "";
  if (!IMAGE_KEY.test(ref)) return json({ error: "not_found" }, 404);
  try {
    return new Response(null, { status: 302, headers: { Location: await r2SignedGet(ref, VIEW_SECONDS), "Cache-Control": "private, max-age=3000" } });
  } catch (e) {
    console.error("[image] sign failed:", e.message);
    return busy(503);
  }
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
