import { adminDb } from "../../lib/firebaseadmin.js";
import { liveNotices } from "../../lib/adminOps.js";
import { mergePlans } from "../../lib/plans.js";
import { publicSeason } from "../../lib/seasonPass.js";
import { publicTrial } from "../../lib/trial.js";
import { STATUS, EXAMS, PUCS } from "../../lib/bank.js";
import { STORED_PYQ_PAPERS } from "../../src/data/pyqPapers.js";

// Public, read-only content every student loads: GET /api/public?what=notices|tricks|plans,
// plus content-bank reads (never metered, spec §4):
//   ?what=topics&exam=NEET&subject=Physics&puc=2nd → { chapters } verified, highest weightage first
//   ?what=pyqSolutions&paper=NEET_2026_Physics_50  → { solutions: { [index]: text } } verified only
// No sign-in needed, and the response is cached on Vercel's CDN for 5 minutes, so thousands
// of students opening the app cost a handful of Firestore reads, not thousands. That's
// also why an edit in the admin panel can take up to ~5 minutes to show.

const CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

const LOADERS = {
  async topics(q) {
    const exam = String(q.exam || ""), subject = String(q.subject || "").slice(0, 40), puc = String(q.puc || "");
    if (!EXAMS.includes(exam) || !PUCS.includes(puc) || !subject) return { chapters: [] };
    // Equality filters only, so Firestore's single-field indexes serve it (no composite index).
    const snap = await adminDb.collection("importantTopics")
      .where("exam", "==", exam).where("subject", "==", subject).where("puc", "==", puc).where("status", "==", STATUS.VERIFIED)
      .limit(40).get();
    const chapters = snap.docs.map((d) => d.data())
      .sort((a, b) => (b.weightRank || 0) - (a.weightRank || 0) || String(a.chKey).localeCompare(String(b.chKey)))
      .map(({ chapter, weightage, topics }) => ({ chapter, weightage, topics }));
    return { chapters };
  },
  async pyqSolutions(q) {
    const paper = String(q.paper || "");
    if (!Object.hasOwn(STORED_PYQ_PAPERS, paper)) return { solutions: {} };
    const snap = await adminDb.collection("pyqSolutions").where("paper", "==", paper).where("status", "==", STATUS.VERIFIED).limit(300).get();
    return { solutions: Object.fromEntries(snap.docs.map((d) => [d.data().index, d.data().solution]).filter(([, s]) => s)) };
  },
  async notices() {
    const snap = await adminDb.collection("notices").where("active", "==", true).limit(50).get();
    return { notices: liveNotices(snap.docs.map((d) => ({ id: d.id, ...d.data() }))) };
  },
  async tricks() {
    const snap = await adminDb.collection("content").doc("tricks").get();
    return { overrides: snap.exists ? snap.data().overrides || {} : {} };
  },
  // Prices, features and AI limits only — never the Razorpay plan ids.
  async plans() {
    const [snap, season, trial] = await Promise.all([
      adminDb.collection("adminConfig").doc("plans").get(),
      adminDb.collection("adminConfig").doc("seasonPass").get(),
      adminDb.collection("adminConfig").doc("trial").get(),
    ]);
    // The monthly cost cap is the team's business, not something to show students.
    const plans = mergePlans(snap.exists ? snap.data().plans || {} : {}).map(({ costCap: _c, ...p }) => p);
    return { plans, seasonPass: publicSeason(season.exists ? season.data() : null), trial: publicTrial(trial.exists ? trial.data() : null) };
  },
};

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const what = String(req.query?.what || "");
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
