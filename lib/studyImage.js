// Study diagrams (/api/image): education-only image generation in the Doubt Desk.
//
// 1. imageCheck (iBuddie Spark) reads the student's request. Study material — a diagram,
//    labelled figure, graph, apparatus, flowchart, cycle, structure or map from the PUC /
//    NEET / JEE / KCET syllabus — becomes a precise drawing brief. Anything else (people,
//    celebrities, art, memes, unsafe content) is refused and not counted.
// 2. The check also sorts the request:
//      "exact"   — ray/circuit/field diagrams, graphs, flowcharts, cycles, tables, structures,
//                  geometry: the strong text model draws it as SVG code (studySvg), so labels
//                  are typed text and geometry follows the rules (₹3–5, tested 2026-12-21);
//      "picture" — organs, cells, apparatus, anything that needs a drawn look: Gemini (studyImage).
//    and gives a library key: the same diagram asked again is served from R2 for free.
// 3. Every new diagram is saved to the library (diagramLibrary/<key>.<ext>). Students whose plan
//    has no diagrams left (or none at all, like Free) still get diagrams already in the library.
// Pure helpers here; the network calls live in api/image.js.

export const MIN_PROMPT = 3;
export const MAX_PROMPT = 500;

export const CHECK_SYSTEM = `You screen requests for iBuddie's study-diagram tool, used by Indian Class 11-12 students preparing for NEET, JEE, KCET and board exams.

ACCEPT only requests for educational visuals a teacher or textbook would draw: labelled diagrams (biology structures, organs, cells), physics set-ups and ray/circuit/field diagrams, chemistry apparatus, molecular structures and reaction mechanisms, graphs and plots, maths figures and geometry, flowcharts, cycles, process diagrams, comparison tables, maps for geography/history.

REFUSE everything else, including: real or fictional people, celebrities, faces, selfies or portraits; animals or objects drawn as art rather than study; memes, cartoons, logos, posters, wallpapers; violence, weapons, gore, nudity or sexual content, drugs, self-harm; anything hateful or political; homework cheating such as filled-in exam answer sheets; requests to copy a book page or a copyrighted picture.

When you accept, write a precise brief for an illustrator: exactly what to draw, the parts to label (correct scientific names), arrows, axes and units, and the layout. Keep it simple and accurate to NCERT / Karnataka PUC textbooks: at most 10 labels, the ones an exam asks about, each named once. Where colour or position carries meaning, state it exactly (e.g. "pulmonary veins in red, entering the left atrium"). Labels in English.

Also decide the KIND:
- "exact" when correctness is in the lines and labels: ray, circuit, field and force diagrams, graphs and plots, flowcharts, cycles, process diagrams, comparison tables, chemical structures and mechanisms, maths figures and geometry, simple labelled block diagrams.
- "picture" when it needs a realistic drawing: organs, cells, tissues, flowers, animals' parts, lab apparatus, maps.

And a KEY: a short lowercase id for exactly this diagram (letters, digits and hyphens, 3-60 characters), so that the same diagram asked in different words gets the same key — e.g. "convex-lens-object-between-f-and-2f", "human-heart-internal-structure", "double-circulation-flowchart", "velocity-time-graph-uniform-acceleration". Make it specific: different cases (object at 2F vs beyond 2F) must get different keys.

Reply with ONLY JSON, no code fences:
{"ok": true, "title": "<3-8 word title>", "kind": "exact" | "picture", "key": "<key>", "brief": "<the drawing brief, at most 120 words>"}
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
    return {
      ok: true, title: String(j.title || "Study diagram").slice(0, 80), brief: j.brief.trim().slice(0, 2000),
      kind: j.kind === "exact" ? "exact" : "picture", key: libraryKey(j.key),
    };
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

// studyImages/<uid>/<id>.<ext> and diagramLibrary/<key>.<ext> — the only keys GET /api/image
// will sign.
export const IMAGE_KEY = /^(studyImages\/[A-Za-z0-9_-]{6,128}\/[a-f0-9]{32}|diagramLibrary\/[a-z0-9][a-z0-9-]{1,58}[a-z0-9])\.(png|jpg|webp|svg)$/;
export const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/svg+xml": "svg" };
export const LIBRARY_EXTS = ["svg", "png", "jpg", "webp"];
export const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));

// The check's key → a safe library key, or null (then the diagram isn't shared).
export function libraryKey(v) {
  const k = String(v || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "");
  return k.length >= 3 ? k : null;
}
export const libraryRef = (key, ext) => `diagramLibrary/${key}.${ext}`;

// ---- exact diagrams as SVG (studySvg route) ----

export const SVG_SYSTEM = `You draw exam-accurate study diagrams for Indian Class 11-12 students (NEET, JEE, KCET, PUC) as one SVG.
Rules:
- Output ONLY the SVG, starting with <svg and ending with </svg>. No markdown, no explanation.
- xmlns="http://www.w3.org/2000/svg", viewBox="0 0 800 600", a white background rect, font-family="Arial, sans-serif".
- Plan the coordinates before drawing so the science is exact: rays obey the lens and mirror rules, graphs have labelled axes with units and correctly placed values, arrows show direction, flowcharts follow the true order.
- NCERT style: clean black lines, flat colours only where colour carries meaning, labels in clear correctly spelled English (font-size 16-18) with thin leader lines, a short bold title at the top.
- Nothing may overlap: keep labels outside drawn shapes and inside the viewBox. At most 10 labels.
- Only plain shapes, paths, lines, text and markers. No scripts, no images, no links, no foreignObject, no external fonts or files.`;

export function svgPrompt(brief) {
  return `Draw this diagram:\n${brief}`;
}

// The model's reply → a safe standalone SVG string, or null. Anything that could run code or
// load something from elsewhere is removed, so the file is just a drawing wherever it's opened.
export function svgFromText(text) {
  const raw = String(text || "");
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < start) return null;
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\s*(script|foreignObject|iframe|object|embed|image|audio|video)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|foreignObject|iframe|object|embed|image|audio|video)\b[^>]*\/?>/gi, "")
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s+(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "")
    .replace(/@import[^;]*;?/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, "none");
  if (!/^<svg[\s>]/.test(svg) || svg.length < 200 || svg.length > 200000) return null;
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}
