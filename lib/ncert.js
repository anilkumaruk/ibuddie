// NCERT textbook grounding for Doubt Desk. The 1st and 2nd PUC NCERT books were written out
// page by page and split into sections (scripts kept outside this repo), each stored in the
// Firestore "ncert" collection with a gemini-embedding-2 vector (768 dims, unit length).
//
// The sections are used only behind the scenes: they go to the AI with the student's doubt so
// the answer follows NCERT's method and symbols and can name the section. Students never get
// the textbook text itself, so /api/ncert only answers our own server (the usage key).

export const NCERT_COLLECTION = "ncert";
export const NCERT_DIM = 768;
export const NCERT_SUBJECTS = ["physics", "chemistry", "biology", "math"];
const EMBED_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent";
const SUBJECT_LABEL = { physics: "Physics", chemistry: "Chemistry", biology: "Biology", math: "Mathematics" };
// Sections further than this (dot product of unit vectors, so 1 = identical) are left out:
// an unrelated section is worse than none. Tested 2026-12-14: real doubts scored 0.69–0.81,
// off-topic questions ("who won the world cup", "write a poem") 0.54–0.60.
export const MIN_SCORE = 0.62;

// The query side of gemini-embedding-2 retrieval (it takes a text prefix, not a task type).
export function queryText(question) {
  return `task: search result | query: ${String(question).slice(0, 4000)}`;
}

export async function embedQuery(question, { key = process.env.GEMINI_API_KEY, signal } = {}) {
  if (!key) throw new Error("GEMINI_API_KEY missing");
  const res = await fetch(EMBED_URL, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({ content: { parts: [{ text: queryText(question) }] }, output_dimensionality: NCERT_DIM }),
  });
  if (!res.ok) throw new Error(`embed ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
  const data = await res.json();
  const values = data?.embedding?.values;
  if (!Array.isArray(values) || values.length !== NCERT_DIM) throw new Error("embed: bad vector");
  return values;
}

// "NCERT Physics Class 12 Part 1, Ch 1 Electric Charges And Fields, §1.4.1 Additivity of charges"
export function sectionLabel(s) {
  // Biology is one book per class; the others come in Part 1 and Part 2.
  const part = s.part && s.subject !== "biology" ? ` Part ${s.part}` : "";
  const book = `NCERT ${SUBJECT_LABEL[s.subject] || s.subject} Class ${s.cls}${part}`;
  const chapter = s.chapterNo ? `Ch ${s.chapterNo} ${s.chapter}` : s.chapter;
  const section = s.section ? `, §${s.section}${s.sectionTitle ? ` ${s.sectionTitle}` : ""}` : "";
  return `${book}, ${chapter}${section}`;
}

// The block added to the student's turn. Kept after the cached system prompt.
export function formatSections(sections) {
  if (!sections?.length) return "";
  const parts = sections.map((s, i) => `[${i + 1}] ${sectionLabel(s)}\n${s.text}`);
  return [
    "<ncert_reference>",
    "Relevant NCERT textbook sections for this doubt (for you only; the student does not see them):",
    "",
    parts.join("\n\n"),
    "</ncert_reference>",
  ].join("\n");
}

export const NCERT_INSTRUCTION =
  "If an <ncert_reference> block is included with the doubt, use it to match NCERT's method, symbols and equations, and end your answer with one short line naming the most relevant section, e.g. \"📘 NCERT Physics Class 12 Part 1, §1.4\". Explain in your own words; never copy sentences from it. If it doesn't match the doubt, ignore it and don't mention it.";

// db: firebase-admin Firestore; toVector: firebase-admin's FieldValue.vector. Both are passed
// in so this file stays importable by edge functions (api/ask), which can't load firebase-admin.
// Returns up to `limit` sections, closest first.
export async function findSections(db, { question, subject, limit = 4, embed = embedQuery, toVector = (v) => v }) {
  if (!NCERT_SUBJECTS.includes(subject) || !String(question || "").trim()) return [];
  const vector = await embed(question);
  const snap = await db
    .collection(NCERT_COLLECTION)
    .where("subject", "==", subject)
    .findNearest({
      vectorField: "embedding",
      queryVector: toVector(vector),
      limit,
      distanceMeasure: "DOT_PRODUCT",
      distanceResultField: "score",
    })
    .get();
  return snap.docs
    .map((d) => {
      const x = d.data();
      return { cls: x.cls, subject: x.subject, part: x.part, chapterNo: x.chapterNo, chapter: x.chapter, section: x.section, sectionTitle: x.sectionTitle, text: x.text, score: x.score };
    })
    .filter((s) => typeof s.score === "number" && s.score >= MIN_SCORE);
}
