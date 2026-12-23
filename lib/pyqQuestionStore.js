import { r2Blob } from "./bankR2.js";
import { STORED_PYQ_PAPERS } from "../src/data/pyqPapers.js";
import { Q_CATALOG, isPaperKey, paperPath, chapterPath } from "./pyqQuestions.js";

// Server-side reads of the transcribed past papers in the content-bank R2 (lib/pyqQuestions.js).

async function readJson(path) {
  const r = await r2Blob.get(path);
  return r ? JSON.parse(r.text) : null;
}

export const loadCatalog = async () => (await readJson(Q_CATALOG)) || { exams: {} };
export const loadPaper = async (key) => (isPaperKey(key) ? readJson(paperPath(key)) : null);
export async function loadChapter(exam, subject, chapter) {
  if (!/^[A-Z]+$/.test(exam) || !/^[A-Za-z]+$/.test(subject)) return [];
  return (await readJson(chapterPath(exam, subject)))?.[chapter] || [];
}

// One real question, from the app bundle or the bank — null if it doesn't exist. Used on the
// server so twin prompts and saved twins only ever point at our stored papers.
export async function realQuestion(paper, index) {
  if (!Number.isInteger(index) || index < 0) return null;
  if (Object.hasOwn(STORED_PYQ_PAPERS, paper)) return STORED_PYQ_PAPERS[paper][index] || null;
  return (await loadPaper(paper))?.[index] || null;
}
