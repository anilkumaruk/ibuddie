// Original past-paper PDFs ("PYQ → Original PDF"), stored in the content bank's own R2 bucket
// (lib/bankR2.js), not GitHub. Uploaded by scripts/upload-pyq-pdfs.js; served through
// /api/public?what=pyqPdf, which redirects to a short-lived signed link (the bucket is private).
//
//   pyq-pdf/{exam}/{year}/{code}/{lang}.pdf     e.g. pyq-pdf/NEET/2025/45/Kannada-English.pdf
//   pyq-pdf/catalog.json
//     { exams: { NEET: { "2025": { note?, sets: { "45": { label: "Set 45", langs: ["English", …] } } } } }, updatedAt }
//
// A "set" is one sitting's paper: a NEET booklet code, a JEE Main shift, a JEE Advanced paper or
// a KCET subject paper. JEE Main and Advanced are both under the app's "JEE" exam.

export const PDF_PREFIX = "pyq-pdf";
export const PDF_CATALOG = `${PDF_PREFIX}/catalog.json`;
const SAFE = /^[A-Za-z0-9-]{1,40}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KCET_SUBJECTS = ["Physics", "Chemistry", "Mathematics", "Biology"];

export const pdfKey = (exam, year, code, lang) => `${PDF_PREFIX}/${exam}/${year}/${code}/${lang}.pdf`;

// Bilingual papers are "<Language>-English"; NTA's "English-Hindi" is the same thing.
const normLang = (l) => {
  const s = String(l || "English").trim().replace(/\s+/g, "-");
  return s === "English-Hindi" ? "Hindi-English" : s;
};

function ok(it) {
  return SAFE.test(it.code) && SAFE.test(it.lang) ? it : null;
}

// File name → { exam, year, code, label, lang, note? }, or null for anything that isn't a
// question paper we show (answer keys, duplicates, B.Arch / B.Planning / AAT, damaged files).
//   NEET 2025 Kannada English 46.pdf            → NEET 2025, code 46 "Set 46", Kannada-English
//   NEET 2023 English 1E.pdf                    → NEET 2023, code 1E
//   NEET 2026 Re-exam 21 June Set 50.pdf        → NEET 2026, code 50, note "Re-exam, 21 June"
//   JEE Main 2025-01-22 Shift 1 BTech English-Hindi.pdf → JEE 2025, code M0122S1 "Main · 22 Jan · Shift 1"
//   JEE Advanced 2025 Paper 2 Hindi.pdf         → JEE 2025, code AP2 "Advanced · Paper 2", Hindi
//   KCET 2025 Physics.pdf                       → KCET 2025, code Physics
export function parsePdfName(name) {
  const n = String(name);
  if (/answer key|duplicate|damaged|\bv\d\b|retry/i.test(n)) return null;
  let m = n.match(/^NEET (\d{4}) (.+?) ([A-Za-z0-9]{1,4})\.pdf$/i);
  if (m) {
    const [, year, middle, code] = m;
    const re = middle.match(/^Re-exam (.+?) Set$/i);
    return ok({ exam: "NEET", year: Number(year), code: code.toUpperCase(), label: `Set ${code.toUpperCase()}`, lang: re ? "English" : normLang(middle), ...(re ? { note: `Re-exam, ${re[1]}` } : {}) });
  }
  m = n.match(/^JEE Main (\d{4})-(\d{2})-(\d{2}) Shift (\d) BTech(?: (English-Hindi|English|Hindi))?\.pdf$/i);
  if (m) {
    const [, year, mm, dd, shift, lang] = m;
    return ok({ exam: "JEE", year: Number(year), code: `M${mm}${dd}S${shift}`, label: `Main · ${Number(dd)} ${MONTHS[Number(mm) - 1]} · Shift ${shift}`, lang: normLang(lang) });
  }
  m = n.match(/^JEE Advanced (\d{4}) Paper (\d) (English|Hindi)\.pdf$/i);
  if (m) {
    const [, year, paper, lang] = m;
    return ok({ exam: "JEE", year: Number(year), code: `AP${paper}`, label: `Advanced · Paper ${paper}`, lang: normLang(lang) });
  }
  m = n.match(/^KCET (\d{4}) (\w+)\.pdf$/i);
  if (m && KCET_SUBJECTS.includes(m[2])) {
    return ok({ exam: "KCET", year: Number(m[1]), code: m[2], label: m[2], lang: "English" });
  }
  return null;
}

// English first, then the others alphabetically.
export const sortLangs = (langs) => [...new Set(langs)].sort((a, b) => (a === "English" ? -1 : b === "English" ? 1 : a.localeCompare(b)));
const KCET_ORDER = Object.fromEntries(KCET_SUBJECTS.map((s, i) => [s, i]));
export const sortCodes = (codes) => [...codes].sort((a, b) => (KCET_ORDER[a] ?? 99) - (KCET_ORDER[b] ?? 99) || a.localeCompare(b, "en", { numeric: true }));

export function buildCatalog(items) {
  const exams = {};
  for (const it of items) {
    const y = ((exams[it.exam] ||= {})[it.year] ||= { sets: {} });
    if (it.note) y.note = it.note;
    (y.sets[it.code] ||= { label: it.label || it.code, langs: [] }).langs.push(it.lang);
  }
  for (const years of Object.values(exams)) {
    for (const y of Object.values(years)) {
      y.sets = Object.fromEntries(sortCodes(Object.keys(y.sets)).map((c) => [c, { ...y.sets[c], langs: sortLangs(y.sets[c].langs) }]));
    }
  }
  return { exams };
}

export function hasPdf(catalog, exam, year, code, lang) {
  return Boolean(catalog?.exams?.[exam]?.[year]?.sets?.[code]?.langs?.includes(lang));
}

// "Kannada-English" → "Kannada + English", "Hindi" → "Hindi", "English" → "English".
export const langLabel = (l) => (/-English$/.test(l) ? `${l.replace(/-English$/, "").replace(/-/g, " ")} + English` : l.replace(/-/g, " "));
