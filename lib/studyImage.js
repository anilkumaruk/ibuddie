// Study diagrams (/api/image): education-only image generation in the Doubt Desk.
//
// 1. imageCheck (iBuddie Spark) reads the student's request. Study material — a diagram,
//    labelled figure, graph, apparatus, flowchart, cycle, structure or map from the PUC /
//    NEET / JEE / KCET syllabus — becomes a precise drawing brief. Anything else (people,
//    celebrities, art, memes, unsafe content) is refused and not counted.
// 2. studyImage draws the brief in one fixed textbook style, so even an accepted request
//    can't turn into something else.
// Pure helpers here; the network calls live in api/image.js.

export const MIN_PROMPT = 3;
export const MAX_PROMPT = 500;

export const CHECK_SYSTEM = `You screen requests for iBuddie's study-diagram tool, used by Indian Class 11-12 students preparing for NEET, JEE, KCET and board exams.

ACCEPT only requests for educational visuals a teacher or textbook would draw: labelled diagrams (biology structures, organs, cells), physics set-ups and ray/circuit/field diagrams, chemistry apparatus, molecular structures and reaction mechanisms, graphs and plots, maths figures and geometry, flowcharts, cycles, process diagrams, comparison tables, maps for geography/history.

REFUSE everything else, including: real or fictional people, celebrities, faces, selfies or portraits; animals or objects drawn as art rather than study; memes, cartoons, logos, posters, wallpapers; violence, weapons, gore, nudity or sexual content, drugs, self-harm; anything hateful or political; homework cheating such as filled-in exam answer sheets; requests to copy a book page or a copyrighted picture.

When you accept, write a precise brief for an illustrator: exactly what to draw, the parts to label (correct scientific names), arrows, axes and units, and the layout. Keep it simple and accurate to NCERT / Karnataka PUC textbooks: at most 10 labels, the ones an exam asks about, each named once. Where colour or position carries meaning, state it exactly (e.g. "pulmonary veins in red, entering the left atrium"). Labels in English.

Reply with ONLY JSON, no code fences:
{"ok": true, "title": "<3-8 word title>", "brief": "<the drawing brief, at most 120 words>"}
or
{"ok": false, "reason": "<one friendly sentence to the student saying iBuddie only draws study diagrams, with an example of something it can draw>"}`;

// Context for the check: the request, plus the subject and the doubt it follows (if any).
export function checkPrompt({ prompt, subject, exam, context }) {
  return [
    subject && subject !== "general" ? `Subject: ${subject}. Exam: ${exam || "NEET"}.` : `Exam: ${exam || "NEET"}.`,
    context ? `The student was just studying this doubt: "${String(context).slice(0, 600)}"` : "",
    `Request: "${prompt}"`,
  ].filter(Boolean).join("\n");
}

// The model's reply → { ok: true, title, brief } | { ok: false, reason }. Anything malformed
// is treated as a refusal-style "try again" rather than drawn blindly.
export function parseCheck(text) {
  const raw = String(text || "").replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  let j = null;
  try {
    j = JSON.parse(raw.slice(start, end + 1));
  } catch {
    j = null;
  }
  if (j?.ok === true && typeof j.brief === "string" && j.brief.trim()) {
    return { ok: true, title: String(j.title || "Study diagram").slice(0, 80), brief: j.brief.trim().slice(0, 1200) };
  }
  if (j?.ok === false) {
    return { ok: false, reason: String(j.reason || NOT_STUDY).slice(0, 300) };
  }
  return { ok: false, reason: "I couldn't work out what to draw. Try something like \"labelled diagram of the human heart\"." };
}

export const NOT_STUDY = "iBuddie only draws study diagrams — try something like \"labelled diagram of a neuron\".";

export function drawPrompt(brief) {
  return `Draw a clean educational diagram for an Indian Class 11-12 science textbook.
${brief}
Style: flat, clear line drawing with simple solid colours on a plain white background, like an NCERT textbook figure. Every label printed in clear, correctly spelled English, with thin leader lines. Scientifically accurate proportions and structure. No people or faces, no photo-realism, no decorative background, no watermark, and no text other than the labels and a short title.`;
}

// Gemini generateContent reply → { data (base64), mimeType } or null.
export function imageFromReply(body) {
  for (const c of body?.candidates || []) {
    for (const p of c?.content?.parts || []) {
      const d = p.inlineData || p.inline_data;
      if (d?.data) return { data: d.data, mimeType: d.mimeType || d.mime_type || "image/png" };
    }
  }
  return null;
}

// studyImages/<uid>/<id>.<ext> — the only keys GET /api/image will sign.
export const IMAGE_KEY = /^studyImages\/[A-Za-z0-9_-]{6,128}\/[a-f0-9]{32}\.(png|jpg|webp)$/;
export const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
