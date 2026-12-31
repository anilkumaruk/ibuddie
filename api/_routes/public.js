import { adminDb } from "../../lib/firebaseadmin.js";
import { bankStore, r2Blob, signedGetUrl } from "../../lib/bankR2.js";
import { PDF_CATALOG, pdfKey, hasPdf } from "../../lib/pyqPdfs.js";
import { liveNotices } from "../../lib/adminOps.js";
import { POSTER_COLLECTION, livePoster } from "../../lib/poster.js";
import { getPlaybackUrl } from "../../lib/storage.js";
import { mergePlans } from "../../lib/plans.js";
import { publicSeason } from "../../lib/seasonPass.js";
import { STATUS, EXAMS, PUCS } from "../../lib/bank.js";
import { STORED_PYQ_PAPERS } from "../../src/data/pyqPapers.js";
import { loadCatalog, loadPaper, loadChapter } from "../../lib/pyqQuestionStore.js";

// Public, read-only content every student loads: GET /api/public?what=notices|poster|tricks|plans,
// plus content-bank reads (never metered, spec §4):
//   ?what=topics&exam=NEET&subject=Physics&puc=2nd → { chapters } verified, highest weightage first
//   ?what=pyqSolutions&paper=NEET_2026_Physics_50  → { solutions: { [index]: text } } verified only
//   ?what=pyqPapers                                 → transcribed real papers in the bank (lib/pyqQuestions.js)
//   ?what=pyqPaper&paper=NEET_2025_Physics_45       → { questions: [question | null] } (index n-1 = printed Qn)
//   ?what=pyqChapter&exam=NEET&subject=Physics&chapter=… → { questions } real questions on that chapter
//   ?what=pyqPdfs                                   → the original-PDF catalog (lib/pyqPdfs.js)
//   ?what=pyqPdf&exam=NEET&year=2025&code=45&lang=English → 302 to a signed link to that PDF
// No sign-in needed, and the response is cached on Vercel's CDN for 5 minutes, so thousands
// of students opening the app cost a handful of Firestore reads, not thousands. That's
// also why an edit in the admin panel can take up to ~5 minutes to show.

const CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

async function pdfCatalog() {
  const r = await r2Blob.get(PDF_CATALOG);
  return r ? JSON.parse(r.text) : { exams: {} };
}

const LOADERS = {
  async pyqPapers() {
    return loadCatalog();
  },
  async pyqPaper(q) {
    return { questions: (await loadPaper(String(q.paper || ""))) || [] };
  },
  async pyqChapter(q) {
    return { questions: await loadChapter(String(q.exam || ""), String(q.subject || ""), String(q.chapter || "").slice(0, 200)) };
  },
  async pyqPdfs() {
    const { exams } = await pdfCatalog();
    return { exams };
  },
  async topics(q) {
    const exam = String(q.exam || ""), subject = String(q.subject || "").slice(0, 40), puc = String(q.puc || "");
    if (!EXAMS.includes(exam) || !PUCS.includes(puc) || !subject) return { chapters: [] };
    const docs = await bankStore.readShard("importantTopics", `${exam}_${subject}`);
    const chapters = Object.values(docs).filter((d) => d.puc === puc && d.status === STATUS.VERIFIED)
      .sort((a, b) => (b.weightRank || 0) - (a.weightRank || 0) || String(a.chKey).localeCompare(String(b.chKey)))
      .map(({ chapter, weightage, topics }) => ({ chapter, weightage, topics }));
    return { chapters };
  },
  async pyqSolutions(q) {
    const paper = String(q.paper || "");
    if (!Object.hasOwn(STORED_PYQ_PAPERS, paper) && !(await loadPaper(paper))) return { solutions: {} };
    const docs = await bankStore.readShard("pyqSolutions", paper);
    return { solutions: Object.fromEntries(Object.values(docs).filter((d) => d.status === STATUS.VERIFIED && d.solution).map((d) => [d.index, d.solution])) };
  },
  async notices() {
    const snap = await adminDb.collection("notices").where("active", "==", true).limit(50).get();
    return { notices: liveNotices(snap.docs.map((d) => ({ id: d.id, ...d.data() }))) };
  },
  // The home poster (lib/poster.js), with a signed image link that outlives the CDN cache.
  async poster() {
    const snap = await adminDb.collection(POSTER_COLLECTION).where("active", "==", true).limit(20).get();
    const p = livePoster(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    if (!p) return { poster: null };
    return { poster: { id: p.id, url: await getPlaybackUrl(p.ref), width: p.width, height: p.height, alt: p.alt || "" } };
  },
  async tricks() {
    const snap = await adminDb.collection("content").doc("tricks").get();
    return { overrides: snap.exists ? snap.data().overrides || {} : {} };
  },
  // Prices, features and AI limits only — never the Razorpay plan ids.
  async plans() {
    const [snap, season] = await Promise.all([
      adminDb.collection("adminConfig").doc("plans").get(),
      adminDb.collection("adminConfig").doc("seasonPass").get(),
    ]);
    // The monthly cost cap is the team's business, not something to show students.
    const plans = mergePlans(snap.exists ? snap.data().plans || {} : {}).map(({ costCap: _c, ...p }) => p);
    return { plans, seasonPass: publicSeason(season.exists ? season.data() : null) };
  },
};

// The bucket is private: send the browser to a link that works for an hour. The redirect itself
// is cached for 10 minutes, well inside that hour.
async function openPdf(q, res) {
  const exam = String(q.exam || ""), year = String(q.year || ""), code = String(q.code || ""), lang = String(q.lang || "English");
  try {
    if (!hasPdf(await pdfCatalog(), exam, year, code, lang)) return res.status(404).json({ error: "Not found" });
    res.setHeader("Cache-Control", "public, max-age=600, s-maxage=600");
    res.setHeader("Location", await signedGetUrl(pdfKey(exam, year, code, lang), 3600));
    return res.status(302).end();
  } catch (e) {
    console.error("public pyqPdf failed:", e);
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "Couldn't open the paper." });
  }
}

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const what = String(req.query?.what || "");
  if (what === "pyqPdf") return openPdf(req.query || {}, res);
  if (!Object.hasOwn(LOADERS, what)) return res.status(404).json({ error: "Not found" });
  try {
    const data = await LOADERS[what](req.query || {});
    res.setHeader("Cache-Control", CACHE);
    return res.status(200).json(data);
  } catch (e) {
    console.error(`public ${what} failed:`, e);
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "Couldn't load." });
  }
}
