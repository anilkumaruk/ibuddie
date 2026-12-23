// Uploads original past-paper PDFs to the content bank's R2 bucket and rebuilds the catalog the
// app reads (lib/pyqPdfs.js). Free: no AI. Files already there with the same size are skipped.
//
//   node --env-file=.env.local scripts/upload-pyq-pdfs.js "<folder>" ["<folder>" …]         dry run
//   node --env-file=.env.local scripts/upload-pyq-pdfs.js "<folder>" ["<folder>" …] --yes   upload
//
// Give every exam's folder in one run: the catalog is rebuilt from exactly these files. Folders
// are searched recursively for names like "NEET 2025 Kannada English 46.pdf" (see parsePdfName);
// sub-folders with "safe to delete" in the name are ignored. --exclude "<file name>" (repeatable)
// leaves out a file, e.g. one that's broken.

import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { bankR2Configured, putFile, headFile, r2Blob } from "../lib/bankR2.js";
import { parsePdfName, pdfKey, buildCatalog, PDF_CATALOG } from "../lib/pyqPdfs.js";

const args = process.argv.slice(2);
const flag = args.includes("--yes") ? "--yes" : null;
const exclude = new Set(args.filter((a, i) => args[i - 1] === "--exclude"));
const folders = args.filter((a, i) => a !== "--yes" && a !== "--exclude" && args[i - 1] !== "--exclude");
if (!folders.length) {
  console.error('Usage: upload-pyq-pdfs.js "<folder>" ["<folder>" …] [--yes]');
  process.exit(1);
}
if (!bankR2Configured()) {
  console.error("BANK_R2_* env vars are missing. Run with --env-file=.env.local.");
  process.exit(1);
}

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return /safe to delete/i.test(n) ? [] : walk(p);
    return [p];
  });
}

const files = folders.flatMap(walk).filter((p) => p.toLowerCase().endsWith(".pdf") && !exclude.has(basename(p)));
const items = [];
const skipped = [];
for (const path of files) {
  const info = parsePdfName(basename(path));
  if (!info) skipped.push(basename(path));
  else items.push({ ...info, path, size: statSync(path).size, key: pdfKey(info.exam, info.year, info.code, info.lang) });
}
const dupes = items.filter((it, i) => items.findIndex((o) => o.key === it.key) !== i);
if (dupes.length) {
  console.error("Two files map to the same paper:", dupes.map((d) => basename(d.path)).join(", "));
  process.exit(1);
}

const catalog = buildCatalog(items);
for (const [exam, years] of Object.entries(catalog.exams)) {
  for (const [year, y] of Object.entries(years).sort()) {
    const codes = Object.entries(y.sets);
    console.log(`${exam} ${year}${y.note ? ` (${y.note})` : ""}: ${codes.length} sets, ${codes.reduce((n, [, s]) => n + s.langs.length, 0)} files`);
  }
}
const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;
console.log(`${items.length} PDFs, ${mb(items.reduce((a, it) => a + it.size, 0))}.`);
console.log(`Skipped ${skipped.length}:\n  ${skipped.sort().join("\n  ") || "none"}`);

if (flag !== "--yes") {
  console.log("\nDry run. Add --yes to upload.");
  process.exit(0);
}

let uploaded = 0, same = 0;
for (const [i, it] of items.entries()) {
  const head = await headFile(it.key);
  if (head?.size === it.size) {
    same++;
  } else {
    const name = `${it.exam} ${it.year} ${it.label.replace(/ · /g, " ")} ${it.lang.replace(/-/g, " ")}.pdf`;
    await putFile(it.key, readFileSync(it.path), { contentType: "application/pdf", disposition: `inline; filename="${name}"` });
    uploaded++;
  }
  process.stdout.write(`\r${i + 1}/${items.length}`);
}
// Check every file is there before publishing the catalog.
for (const it of items) {
  const head = await headFile(it.key);
  if (head?.size !== it.size) {
    console.error(`\nMissing or wrong size after upload: ${it.key}`);
    process.exit(1);
  }
}
const ok = await r2Blob.put(PDF_CATALOG, JSON.stringify({ ...catalog, updatedAt: Date.now() }));
if (!ok) throw new Error("Couldn't write the catalog");
console.log(`\nDone: ${uploaded} uploaded, ${same} already there. Catalog updated.`);
