// Store the transcribed real papers (scripts/pyq/build.py → <work>/<paper>/paper.json) in the
// content-bank R2 as lib/pyqQuestions.js describes. Rewrites the catalog and chapter files from
// every paper given, so always pass all of them.
//
//   node --env-file=.env.local scripts/upload-pyq-questions.js ~/ibuddie-pyq-work          (dry run)
//   node --env-file=.env.local scripts/upload-pyq-questions.js ~/ibuddie-pyq-work --yes
//   … --yes --papers-only   only the paper files: nothing links to a new paper until the catalog
//                           and chapter files go up, so new question kinds can wait for the app
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildQuestionFiles } from "../lib/pyqQuestions.js";
import { r2Blob } from "../lib/bankR2.js";

const args = process.argv.slice(2);
const write = args.includes("--yes");
const work = args.find((a) => !a.startsWith("--"));
if (!work) throw new Error("Usage: upload-pyq-questions.js <work dir> [--yes]");

const papers = readdirSync(work)
  .map((d) => join(work, d, "paper.json"))
  .filter(existsSync)
  .map((f) => JSON.parse(readFileSync(f, "utf8")));
const files = buildQuestionFiles(papers);

for (const p of papers) {
  const counts = Object.entries(p.subjects).map(([s, l]) => `${s} ${l.length}`).join(", ");
  console.log(`${p.exam} ${p.year} ${p.code}: ${counts}`);
}
const total = papers.reduce((n, p) => n + Object.values(p.subjects).reduce((m, l) => m + l.length, 0), 0);
console.log(`${papers.length} papers, ${total} questions, ${Object.keys(files).length} files`);
if (!write) {
  console.log("Dry run. Add --yes to upload.");
  process.exit(0);
}
const papersOnly = args.includes("--papers-only");
for (const [key, data] of Object.entries(files)) {
  if (papersOnly && !key.includes("/papers/")) continue;
  await r2Blob.put(key, JSON.stringify(data));
  const back = await r2Blob.get(key, { fresh: true });
  if (back?.text !== JSON.stringify(data)) throw new Error(`Check failed for ${key}`);
  console.log("ok", key);
}
