// AI lecture for one topic-map topic (AI_COST_PLAN_SPEC.md §4 "AI Lecture: custom topic").
// POST { code: "PHY1-04.02" } → streams the lecture script as plain text.
//
//   1. Already in the library → served from there, free (no gate, no count).
//   2. Otherwise: needs a lecture left this month; the script streams from the lecture route,
//      is saved to the library (so every later student gets it free), and only then counts 1.
//      If the student leaves mid-way, generation still finishes and is saved and counted.
//
// The narration is spoken in the browser by our own voice service (/api/text-to-speech).
import { callModel } from "../lib/ai/callModel.js";
import { gate, json, busy, reportToServer } from "../lib/ai/gate.js";
import { topicInfo } from "../lib/lessonVideos.js";
import { LECTURE_SYSTEM, lectureUserPrompt, cleanLecture } from "../lib/lecture.js";

export const config = { runtime: "edge" };

const TEXT_HEADERS = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" };

async function cached(req, code) {
  try {
    const res = await fetch(new URL("/api/bank", req.url), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: req.headers.get("authorization") || "" },
      body: JSON.stringify({ action: "lecture", code }),
    });
    if (!res.ok) return null;
    return (await res.json()).lecture || null;
  } catch {
    return null;
  }
}

export default async function handler(req, context) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const body = await req.json().catch(() => ({}));
  const info = topicInfo(body.code);
  if (!info) return json({ error: "unknown_topic" }, 400);
  if (!req.headers.get("authorization")) return json({ error: "auth_required" }, 401);

  const hit = await cached(req, info.code);
  if (hit?.script) return new Response(hit.script, { headers: { ...TEXT_HEADERS, "X-Lecture-Source": "library" } });

  const g = await gate(req, "lecture", context);
  if (g.response) return g.response;

  const result = await callModel("lecture", {
    system: LECTURE_SYSTEM,
    messages: [{ role: "user", content: lectureUserPrompt(info) }],
    stream: true,
    onUsage: g.logUsage,
  });
  if (!result.ok) return busy(result.status);

  // Tee: the student gets the text as it's written; the whole script is kept for the library.
  const reader = result.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let gone = false;
  let out;
  const stream = new ReadableStream({
    start(c) {
      out = c;
    },
    cancel() {
      gone = true;
    },
  });
  const pump = (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        if (!gone) {
          try {
            out.enqueue(value);
          } catch {
            gone = true;
          }
        }
      }
      const lecture = cleanLecture(text);
      if (lecture.ok) {
        reportToServer(req, "bank", { action: "lecture-save", code: info.code, script: lecture.script }, context);
        await g.commit(); // only a complete, saved lecture counts
      } else {
        console.error("[lecture] too short to keep:", info.code, lecture.words, "words");
      }
      if (!gone) out.close();
    } catch (e) {
      console.error("[lecture] stream failed:", e.message);
      if (!gone) {
        try {
          out.error(e);
        } catch {
          /* already closed */
        }
      }
    }
  })();
  context?.waitUntil?.(pump);
  return new Response(stream, { headers: { ...TEXT_HEADERS, "X-Lecture-Source": "new" } });
}
