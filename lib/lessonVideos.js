// Video lessons for AI Lecture: filename convention, topic lookup, catalog keys and storage paths.
// Shared by scripts/upload-lesson-videos.js, the admin panel (src/admin/) and
// api/_routes/{lesson-videos,admin}.js.
//
// Lessons are identified by the topic IDs of the Karnataka PUC chapter & topic map
// (src/data/topicMap.js): SUBJECT+YEAR-CHAPTER.TOPIC, e.g. PHY1-04.05. Filenames as exported
// from the video tool:
//   "PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4"
//   "PHY1-01.01 SI Units - iBuddie AI Lecture (Portrait).mp4"
//    │  │ │  └ topic number within the chapter
//    │  │ └ chapter number (topic map order)
//    │  └ PUC year: 1 = 1st PUC, 2 = 2nd PUC
//    └ subject: PHY, CHE/CHEM, BIO, MAT/MATH
// Everything after " - " is ignored except "(Portrait)", which marks the phone version.
// Chapter and topic names always come from the topic map, never from the filename.

import { TOPIC_MAP } from "../src/data/topicMap.js";

const SUBJECTS = { PHY: "Physics", CHE: "Chemistry", CHEM: "Chemistry", BIO: "Biology", MAT: "Mathematics", MATH: "Mathematics" };
export const SUBJECT_CODES = { Physics: "PHY", Chemistry: "CHE", Mathematics: "MAT", Biology: "BIO" };
export const VIDEO_VARIANTS = ["landscape", "portrait"];

// Catalog: lessonVideos/{subject} → { lessons: [...] } — one doc per subject, so listing costs one read.
export const LESSON_VIDEO_COLLECTION = "lessonVideos";

const pad = (n) => String(n).padStart(2, "0");

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function topicCode(subject, year, chapterNo, lessonNo) {
  return `${SUBJECT_CODES[subject]}${year === "1st" ? 1 : 2}-${pad(chapterNo)}.${pad(lessonNo)}`;
}

// Looks a topic ID up in the topic map. Returns null for codes that aren't in it.
//   topicInfo("PHY1-04.05") → { code, subject: "Physics", year: "1st", chapterNo: 4, lessonNo: 5,
//     chapter: "Laws of Motion", appChapter: "Laws of Motion", title: "Newton's third law of motion" }
export function topicInfo(code) {
  const m = String(code || "").match(/^([A-Z]{3,4})([12])-(\d{1,2})\.(\d{1,2})$/i);
  if (!m) return null;
  const subject = SUBJECTS[m[1].toUpperCase()];
  if (!subject) return null;
  const year = m[2] === "1" ? "1st" : "2nd";
  const chapterNo = Number(m[3]);
  const lessonNo = Number(m[4]);
  const chapter = TOPIC_MAP[subject]?.[year]?.[chapterNo - 1];
  const title = chapter?.topics[lessonNo - 1];
  if (!title) return null;
  return { code: topicCode(subject, year, chapterNo, lessonNo), subject, year, chapterNo, lessonNo, chapter: chapter.name, appChapter: chapter.app, title };
}

// Every topic in map order — the admin panel's content tracker iterates this.
export function allTopics() {
  const out = [];
  for (const subject of Object.keys(TOPIC_MAP)) {
    for (const year of ["1st", "2nd"]) {
      TOPIC_MAP[subject][year].forEach((chapter, ci) => {
        chapter.topics.forEach((title, ti) => {
          out.push({ code: topicCode(subject, year, ci + 1, ti + 1), subject, year, chapterNo: ci + 1, lessonNo: ti + 1, chapter: chapter.name, appChapter: chapter.app, title });
        });
      });
    }
  }
  return out;
}

// Parses an exported video filename. Returns null when the name doesn't follow the convention;
// otherwise the topic (inMap: false and null names when the code isn't in the topic map), the
// variant, and the title as written in the filename.
export function parseLessonFilename(filename) {
  const base = String(filename).split(/[\\/]/).pop().replace(/\.(mp4|m4v|mov|webm)$/i, "");
  const m = base.match(/^([A-Za-z]{3,4})([12])-(\d{1,2})\.(\d{1,2})\s+(.+?)(?:\s+-\s+(.*))?$/);
  if (!m) return null;
  const [, subj, yearDigit, chapter, lesson, rawTitle, suffix = ""] = m;
  const subject = SUBJECTS[subj.toUpperCase()];
  if (!subject) return null;

  const year = yearDigit === "1" ? "1st" : "2nd";
  const chapterNo = Number(chapter);
  const lessonNo = Number(lesson);
  const code = topicCode(subject, year, chapterNo, lessonNo);
  const info = topicInfo(code);
  const variant = /\(portrait\)/i.test(suffix) || /\(portrait\)/i.test(rawTitle) ? "portrait" : "landscape";
  const fileTitle = rawTitle.replace(/\s*\((portrait|landscape)\)\s*$/i, "").trim();

  return {
    code, subject, year, chapterNo, lessonNo,
    chapter: info?.chapter || null,
    appChapter: info?.appChapter || null,
    title: info?.title || fileTitle,
    fileTitle,
    inMap: Boolean(info),
    variant,
  };
}

// R2 object keys, e.g. lesson-videos/physics/1st/phy1-01-01/landscape.mp4
export function lessonObjectKeys({ code, subject, year }) {
  const dir = `lesson-videos/${slug(subject)}/${year}/${slug(code)}`;
  return {
    landscape: `${dir}/landscape.mp4`,
    portrait: `${dir}/portrait.mp4`,
    poster: `${dir}/poster.jpg`,
  };
}

// Orders a catalog for display: by year, chapter, then lesson.
export function sortLessons(lessons) {
  return [...lessons].sort((a, b) => a.year.localeCompare(b.year) || a.chapterNo - b.chapterNo || a.lessonNo - b.lessonNo);
}

// Returns the subject's new lessons array with `code` upserted. `uploaded` holds the variants
// just uploaded ({ landscape?: {ref, durationSec, width, height, bytes}, portrait?: … });
// variants uploaded earlier are kept. posterRef: new poster, or undefined to keep the old one.
export function upsertLesson(list, code, uploaded, posterRef, now = Date.now()) {
  const info = topicInfo(code);
  if (!info) throw new Error(`${code} is not in the topic map`);
  const prev = list.find((l) => l.code === info.code);
  const variants = { ...(prev?.variants || {}), ...uploaded };
  const main = variants.landscape || variants.portrait;
  const lesson = {
    code: info.code, subject: info.subject, year: info.year, chapterNo: info.chapterNo, lessonNo: info.lessonNo,
    chapter: info.chapter, title: info.title,
    posterRef: posterRef || prev?.posterRef || null,
    durationSec: main?.durationSec || null,
    variants,
    updatedAt: now,
  };
  return [...list.filter((l) => l.code !== info.code), lesson];
}

// Removes one variant (or the whole lesson when variant is omitted or it was the last one).
// Returns { lessons, removedRefs } — the R2 refs the caller should delete.
export function removeLessonVariant(list, code, variant) {
  const prev = list.find((l) => l.code === code);
  if (!prev) return { lessons: list, removedRefs: [] };
  const variants = { ...(prev.variants || {}) };
  const removedRefs = [];
  for (const v of variant ? [variant] : VIDEO_VARIANTS) {
    if (variants[v]) removedRefs.push(variants[v].ref);
    delete variants[v];
  }
  const rest = list.filter((l) => l.code !== code);
  if (!variants.landscape && !variants.portrait) {
    if (prev.posterRef) removedRefs.push(prev.posterRef);
    return { lessons: rest, removedRefs };
  }
  const main = variants.landscape || variants.portrait;
  return { lessons: [...rest, { ...prev, variants, durationSec: main.durationSec || null, updatedAt: Date.now() }], removedRefs };
}
