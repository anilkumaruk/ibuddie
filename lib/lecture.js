// AI lectures (AI_COST_PLAN_SPEC.md §4): a spoken-style lecture for one topic of the topic map,
// written once and kept in lectureLibrary/{topic code}, so every later student gets it from the
// cache for free. Shared by /api/lecture (on demand) and scripts/build-content-bank.js (ahead of
// time). Edge-safe: no Node APIs.
//
// lectureLibrary/{code} = { code, subject, year, chapterNo, chapter, title, script, words,
//                           source: "live" | "batch", createdAt }
// lectureIndex/{subject} = { codes: [code, …] } — which topics already have one (one read per page).

export const LECTURE_SYSTEM = `You are iBuddie's lecturer: a warm, clear teacher recording a short audio lecture for Karnataka PUC students preparing for NEET, JEE, KCET and the PUC board exams.
Write the lecture for the ONE topic named, about 900 to 1,100 words (around seven minutes spoken).
Structure:
- First line: "# " and the topic title.
- Then 4 to 6 sections, each starting with a "## " heading line, followed by short spoken paragraphs.
- Open with why the topic matters, build the idea step by step with one everyday example, cover the key formula or fact and how exams test it, include one short worked example, and end with a three-point recap.
Style: this will be read aloud. Short sentences. Say formulas in words as well as symbols ("v equals u plus a t"). Plain text with Unicode for maths (², √, π, ×). No LaTeX, no markdown other than the # and ## lines, no bullet symbols, no tables.
Stay within the named chapter and the PUC syllabus.`;

export function lectureUserPrompt(info) {
  return `Subject: ${info.subject} — ${info.year} PUC\nChapter: ${info.chapter}\nTopic: ${info.title}`;
}

// The stored script, cleaned. Too short = a failed or cut-off answer, not worth caching.
export const MIN_LECTURE_WORDS = 300;
export function cleanLecture(text) {
  const script = String(text || "").replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 20000);
  const words = script.split(/\s+/).filter(Boolean).length;
  return { script, words, ok: words >= MIN_LECTURE_WORDS };
}

// Script → [{ heading, paragraphs[] }] for the reader. Text before the first "## " goes in an
// untitled section; the "# " title line is dropped (the reader shows the topic title).
export function lectureSections(script) {
  const sections = [];
  let cur = { heading: "", paragraphs: [] };
  for (const block of String(script || "").split(/\n\s*\n|\n(?=##?\s)/)) {
    const line = block.trim();
    if (!line) continue;
    if (/^#\s/.test(line)) continue;
    const h = line.match(/^##\s+(.*?)(?:\n([\s\S]*))?$/);
    if (h) {
      if (cur.heading || cur.paragraphs.length) sections.push(cur);
      cur = { heading: h[1].trim(), paragraphs: h[2]?.trim() ? [h[2].trim()] : [] };
    } else {
      cur.paragraphs.push(line);
    }
  }
  if (cur.heading || cur.paragraphs.length) sections.push(cur);
  return sections;
}
