// Video lessons for AI Lecture: filename convention, catalog keys and storage paths.
// Shared by scripts/upload-lesson-videos.js (uploads) and api/_routes/lesson-videos.js (playback).
//
// Filename convention (as exported from the video tool):
//   "PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4"
//   "PHY1-01.01 SI Units - iBuddie AI Lecture (Portrait).mp4"
//    │  │ │  └ lesson number within the chapter
//    │  │ └ chapter number (1-based, PUC_SYLLABUS order)
//    │  └ PUC year: 1 = 1st PUC, 2 = 2nd PUC
//    └ subject: PHY, CHE/CHEM, BIO, MAT/MATH
// Everything after " - " is ignored except "(Portrait)", which marks the phone version.

import { PUC_SYLLABUS } from "../src/data/pucSyllabus.js";

const SUBJECTS = { PHY: "Physics", CHE: "Chemistry", CHEM: "Chemistry", BIO: "Biology", MAT: "Mathematics", MATH: "Mathematics" };
const SUBJECT_CODES = { Physics: "PHY", Chemistry: "CHE", Biology: "BIO", Mathematics: "MAT" };

// Catalog: lessonVideos/{subject} → { lessons: [...] } — one doc per subject, so listing costs one read.
export const LESSON_VIDEO_COLLECTION = "lessonVideos";

function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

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
  const chapterName = PUC_SYLLABUS[subject]?.[year]?.[chapterNo - 1] || null;
  const pad = (n) => String(n).padStart(2, "0");
  const code = `${SUBJECT_CODES[subject]}${yearDigit}-${pad(chapterNo)}.${pad(lessonNo)}`;
  const variant = /\(portrait\)/i.test(suffix) || /\(portrait\)/i.test(rawTitle) ? "portrait" : "landscape";
  const title = rawTitle.replace(/\s*\((portrait|landscape)\)\s*$/i, "").trim();

  return { code, subject, year, chapterNo, lessonNo, chapter: chapterName, title, variant };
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
