// Tests for the video-lesson filename convention (lib/lessonVideos.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLessonFilename, lessonObjectKeys, sortLessons } from "./lessonVideos.js";

test("parses the cinematic landscape export", () => {
  assert.deepEqual(parseLessonFilename("PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4"), {
    code: "PHY1-01.01", subject: "Physics", year: "1st", chapterNo: 1, lessonNo: 1,
    chapter: "Physical World and Measurement", title: "SI Units", variant: "landscape",
  });
});

test("detects the portrait (phone) version and full paths", () => {
  const p = parseLessonFilename("/Users/x/Download/PHY1-01.01 SI Units - iBuddie AI Lecture (Portrait).mp4");
  assert.equal(p.variant, "portrait");
  assert.equal(p.code, "PHY1-01.01");
  assert.equal(parseLessonFilename("PHY1-01.02 Significant Figures - iBuddie AI Lecture (Landscape).mp4").variant, "landscape");
});

test("handles other subjects, 2nd PUC, unpadded numbers and no suffix", () => {
  const c = parseLessonFilename("CHEM2-3.4 Nernst Equation.mp4");
  assert.equal(c.code, "CHE2-03.04");
  assert.equal(c.subject, "Chemistry");
  assert.equal(c.year, "2nd");
  assert.equal(c.chapter, "Electrochemistry");
  assert.equal(c.title, "Nernst Equation");
  assert.equal(parseLessonFilename("MATH1-01.01 Sets.mov").subject, "Mathematics");
});

test("rejects files that don't follow the convention", () => {
  assert.equal(parseLessonFilename("Business_Name_iBuddie__Busine.mp4"), null);
  assert.equal(parseLessonFilename("XYZ1-01.01 Something.mp4"), null);
  assert.equal(parseLessonFilename("PHY3-01.01 Bad year.mp4"), null);
});

test("object keys are stable and URL-safe", () => {
  const p = parseLessonFilename("PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4");
  assert.deepEqual(lessonObjectKeys(p), {
    landscape: "lesson-videos/physics/1st/phy1-01-01/landscape.mp4",
    portrait: "lesson-videos/physics/1st/phy1-01-01/portrait.mp4",
    poster: "lesson-videos/physics/1st/phy1-01-01/poster.jpg",
  });
});

test("sortLessons orders by year, chapter, lesson", () => {
  const l = (year, chapterNo, lessonNo) => ({ year, chapterNo, lessonNo });
  assert.deepEqual(sortLessons([l("2nd", 1, 1), l("1st", 2, 1), l("1st", 1, 3), l("1st", 1, 1)]), [l("1st", 1, 1), l("1st", 1, 3), l("1st", 2, 1), l("2nd", 1, 1)]);
});
