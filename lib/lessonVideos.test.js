// Tests for the video-lesson filename convention and catalog helpers (lib/lessonVideos.js). Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLessonFilename, lessonObjectKeys, sortLessons, topicInfo, allTopics, upsertLesson, removeLessonVariant } from "./lessonVideos.js";
import { TOPIC_MAP } from "../src/data/topicMap.js";
import { PUC_SYLLABUS } from "../src/data/pucSyllabus.js";

test("parses the cinematic landscape export, naming the topic from the topic map", () => {
  assert.deepEqual(parseLessonFilename("PHY1-01.01 SI Units - iBuddie Cinematic Lesson.mp4"), {
    code: "PHY1-01.01", subject: "Physics", year: "1st", chapterNo: 1, lessonNo: 1,
    chapter: "Units and Measurements", appChapter: "Physical World and Measurement",
    title: "The International System of Units (SI) – base and derived units", fileTitle: "SI Units",
    inMap: true, variant: "landscape",
  });
});

test("detects the portrait (phone) version and full paths", () => {
  const p = parseLessonFilename("/Users/x/Download/PHY1-01.01 SI Units - iBuddie AI Lecture (Portrait).mp4");
  assert.equal(p.variant, "portrait");
  assert.equal(p.code, "PHY1-01.01");
  assert.equal(parseLessonFilename("PHY1-01.02 Significant Figures - iBuddie AI Lecture (Landscape).mp4").variant, "landscape");
});

test("handles other subjects, 2nd PUC, unpadded numbers and no suffix", () => {
  const c = parseLessonFilename("CHEM2-2.3 Nernst Equation.mp4");
  assert.equal(c.code, "CHE2-02.03");
  assert.equal(c.subject, "Chemistry");
  assert.equal(c.year, "2nd");
  assert.equal(c.chapter, "Electrochemistry");
  assert.equal(c.title, "Nernst equation");
  assert.equal(parseLessonFilename("MATH1-01.01 Sets.mov").subject, "Mathematics");
});

test("codes outside the topic map parse but are flagged", () => {
  const p = parseLessonFilename("PHY1-01.09 Extra.mp4"); // chapter 1 has 6 topics
  assert.equal(p.inMap, false);
  assert.equal(p.chapter, null);
  assert.equal(p.title, "Extra");
});

test("rejects files that don't follow the convention", () => {
  assert.equal(parseLessonFilename("Business_Name_iBuddie__Busine.mp4"), null);
  assert.equal(parseLessonFilename("XYZ1-01.01 Something.mp4"), null);
  assert.equal(parseLessonFilename("PHY3-01.01 Bad year.mp4"), null);
});

test("topic map matches the PDF: 804 topics, and every chapter maps to an app chapter", () => {
  const topics = allTopics();
  assert.equal(topics.length, 804);
  assert.equal(new Set(topics.map((t) => t.code)).size, 804);
  const count = (s, y) => topics.filter((t) => t.subject === s && t.year === y).length;
  assert.deepEqual([count("Physics", "1st"), count("Physics", "2nd"), count("Chemistry", "1st"), count("Chemistry", "2nd")], [122, 114, 92, 101]);
  assert.deepEqual([count("Mathematics", "1st"), count("Mathematics", "2nd"), count("Biology", "1st"), count("Biology", "2nd")], [70, 69, 135, 101]);
  for (const subject of Object.keys(TOPIC_MAP)) {
    for (const year of ["1st", "2nd"]) {
      for (const ch of TOPIC_MAP[subject][year]) assert.ok(PUC_SYLLABUS[subject][year].includes(ch.app), `${subject} ${year} ${ch.name} → ${ch.app}`);
    }
  }
  assert.equal(topicInfo("PHY1-04.05").title, "Newton's third law of motion");
  assert.equal(topicInfo("phy1-4.5").code, "PHY1-04.05");
  assert.equal(topicInfo("BIO2-13.07").title, "Ex situ conservation");
  assert.equal(topicInfo("BIO1-14.01").appChapter, "Human Physiology");
  assert.equal(topicInfo("BIO2-13.08"), null);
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

test("upsertLesson keeps the other orientation and the old poster", () => {
  const land = { ref: "r2://a/landscape.mp4", durationSec: 200, width: 1920, height: 1080, bytes: 10 };
  const port = { ref: "r2://a/portrait.mp4", durationSec: 170, width: 1080, height: 1920, bytes: 9 };
  let list = upsertLesson([], "PHY1-01.01", { landscape: land }, "r2://a/poster.jpg", 1);
  list = upsertLesson(list, "PHY1-01.01", { portrait: port }, undefined, 2);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].variants, { landscape: land, portrait: port });
  assert.equal(list[0].posterRef, "r2://a/poster.jpg");
  assert.equal(list[0].durationSec, 200);
  assert.equal(list[0].chapter, "Units and Measurements");
  assert.throws(() => upsertLesson([], "PHY1-01.09", { landscape: land }));
});

test("removeLessonVariant drops a variant, and the poster with the last one", () => {
  const list = upsertLesson([], "PHY1-01.01", { landscape: { ref: "r2://l" }, portrait: { ref: "r2://p", durationSec: 5 } }, "r2://poster");
  const one = removeLessonVariant(list, "PHY1-01.01", "landscape");
  assert.deepEqual(one.removedRefs, ["r2://l"]);
  assert.deepEqual(Object.keys(one.lessons[0].variants), ["portrait"]);
  const none = removeLessonVariant(one.lessons, "PHY1-01.01", "portrait");
  assert.deepEqual(none.removedRefs, ["r2://p", "r2://poster"]);
  assert.equal(none.lessons.length, 0);
  assert.deepEqual(removeLessonVariant([], "PHY1-01.01").removedRefs, []);
});
