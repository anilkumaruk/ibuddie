import test from "node:test";
import assert from "node:assert/strict";
import { formatSections, sectionLabel, findSections, queryText, MIN_SCORE } from "./ncert.js";

const sec = {
  cls: 12, subject: "physics", part: "1", chapterNo: 1, chapter: "Electric Charges And Fields",
  section: "1.4.1", sectionTitle: "Additivity of charges", text: "Charges add up like real numbers.",
};

test("labels a section the way answers cite it", () => {
  assert.equal(sectionLabel(sec), "NCERT Physics Class 12 Part 1, Ch 1 Electric Charges And Fields, §1.4.1 Additivity of charges");
  assert.equal(sectionLabel({ ...sec, chapterNo: null, chapter: "Answers", section: null }), "NCERT Physics Class 12 Part 1, Answers");
  assert.equal(sectionLabel({ ...sec, subject: "biology", chapterNo: 8, chapter: "Microbes In Human Welfare", section: null }), "NCERT Biology Class 12, Ch 8 Microbes In Human Welfare");
});

test("no sections → no reference block", () => {
  assert.equal(formatSections([]), "");
  assert.equal(formatSections(undefined), "");
});

test("reference block wraps numbered, labelled sections", () => {
  const block = formatSections([sec]);
  assert.match(block, /^<ncert_reference>/);
  assert.match(block, /\[1\] NCERT Physics Class 12/);
  assert.match(block, /Charges add up like real numbers\./);
  assert.match(block, /<\/ncert_reference>$/);
});

test("query text uses gemini-embedding-2's search prefix", () => {
  assert.equal(queryText("what is coulomb law"), "task: search result | query: what is coulomb law");
});

test("skips the lookup for General mode and empty questions", async () => {
  let calls = 0;
  const embed = async () => { calls++; return []; };
  assert.deepEqual(await findSections({}, { question: "hi there", subject: "general", embed }), []);
  assert.deepEqual(await findSections({}, { question: "   ", subject: "physics", embed }), []);
  assert.equal(calls, 0);
});

test("keeps only close enough sections, filtered by subject", async () => {
  const seen = {};
  const db = {
    collection(name) {
      seen.collection = name;
      return {
        where(field, op, value) {
          seen.where = [field, op, value];
          return {
            findNearest(opts) {
              seen.opts = opts;
              return {
                async get() {
                  return { docs: [{ data: () => ({ ...sec, score: 0.8 }) }, { data: () => ({ ...sec, section: "9.9", score: MIN_SCORE - 0.1 }) }] };
                },
              };
            },
          };
        },
      };
    },
  };
  const out = await findSections(db, { question: "coulomb law", subject: "physics", embed: async () => new Array(768).fill(0) });
  assert.equal(seen.collection, "ncert");
  assert.deepEqual(seen.where, ["subject", "==", "physics"]);
  assert.equal(seen.opts.distanceMeasure, "DOT_PRODUCT");
  assert.equal(out.length, 1);
  assert.equal(out[0].section, "1.4.1");
});
