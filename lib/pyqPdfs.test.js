import test from "node:test";
import assert from "node:assert/strict";
import { parsePdfName, buildCatalog, hasPdf, pdfKey, langLabel } from "./pyqPdfs.js";

test("parsePdfName: NEET file names", () => {
  assert.deepEqual(parsePdfName("NEET 2025 Kannada English 46.pdf"), { exam: "NEET", year: 2025, code: "46", label: "Set 46", lang: "Kannada-English" });
  assert.deepEqual(parsePdfName("NEET 2025 English 45.pdf"), { exam: "NEET", year: 2025, code: "45", label: "Set 45", lang: "English" });
  assert.equal(parsePdfName("NEET 2024 Hindi-English Q6.pdf").lang, "Hindi-English");
  assert.equal(parsePdfName("NEET 2023 English 1E.pdf").code, "1E");
  assert.equal(parsePdfName("NEET 2026 Re-exam 21 June Set 50.pdf").note, "Re-exam, 21 June");
  assert.equal(parsePdfName("NEET 2024 Final Answer Key 4 June 2024.pdf"), null);
  assert.equal(parsePdfName("NEET 2024 Hindi-English T6 duplicate.pdf"), null);
  assert.equal(parsePdfName("notes.pdf"), null);
});

test("parsePdfName: JEE Main, JEE Advanced and KCET", () => {
  assert.deepEqual(parsePdfName("JEE Main 2025-01-22 Shift 1 BTech English-Hindi.pdf"), { exam: "JEE", year: 2025, code: "M0122S1", label: "Main · 22 Jan · Shift 1", lang: "Hindi-English" });
  assert.equal(parsePdfName("JEE Main 2022-06-24 Shift 2 BTech Hindi.pdf").lang, "Hindi");
  assert.equal(parsePdfName("JEE Main 2026-04-02 Shift 1 BTech.pdf").lang, "English");
  assert.equal(parsePdfName("JEE Main 2023-01-28 Shift 2 BArch English-Hindi.pdf"), null);
  assert.equal(parsePdfName("JEE Main 2025-04-09 Shift 1 BArch DAMAGED on NTA site.pdf"), null);
  assert.equal(parsePdfName("JEE Main 2022-06-27 Shift 1 BTech English v2.pdf"), null);
  assert.deepEqual(parsePdfName("JEE Advanced 2025 Paper 2 Hindi.pdf"), { exam: "JEE", year: 2025, code: "AP2", label: "Advanced · Paper 2", lang: "Hindi" });
  assert.equal(parsePdfName("JEE Advanced 2025 AAT.pdf"), null);
  assert.deepEqual(parsePdfName("KCET 2025 Physics.pdf"), { exam: "KCET", year: 2025, code: "Physics", label: "Physics", lang: "English" });
  assert.equal(parsePdfName("KCET 2024 Kannada.pdf"), null);
  assert.equal(parsePdfName("KCET 2025 Answer Key Biology.pdf"), null);
});

test("buildCatalog sorts codes, keeps labels and puts English first", () => {
  const c = buildCatalog([
    { exam: "NEET", year: 2025, code: "46", label: "Set 46", lang: "Tamil-English" },
    { exam: "NEET", year: 2025, code: "46", label: "Set 46", lang: "English" },
    { exam: "NEET", year: 2025, code: "45", label: "Set 45", lang: "English" },
    { exam: "NEET", year: 2026, code: "50", label: "Set 50", lang: "English", note: "Re-exam, 21 June" },
    { exam: "KCET", year: 2025, code: "Mathematics", label: "Mathematics", lang: "English" },
    { exam: "KCET", year: 2025, code: "Physics", label: "Physics", lang: "English" },
  ]);
  assert.deepEqual(Object.keys(c.exams.NEET[2025].sets), ["45", "46"]);
  assert.deepEqual(c.exams.NEET[2025].sets["46"], { label: "Set 46", langs: ["English", "Tamil-English"] });
  assert.deepEqual(Object.keys(c.exams.KCET[2025].sets), ["Physics", "Mathematics"]);
  assert.equal(c.exams.NEET[2026].note, "Re-exam, 21 June");
  assert.equal(hasPdf(c, "NEET", "2025", "46", "Tamil-English"), true);
  assert.equal(hasPdf(c, "NEET", "2025", "46", "Hindi-English"), false);
  assert.equal(pdfKey("NEET", 2025, "46", "English"), "pyq-pdf/NEET/2025/46/English.pdf");
  assert.equal(langLabel("Kannada-English"), "Kannada + English");
  assert.equal(langLabel("Hindi"), "Hindi");
});
