import { adminDb } from "../../lib/firebaseadmin.js";
import { liveNotices } from "../../lib/adminOps.js";
import { mergePlans } from "../../lib/plans.js";

// Public, read-only content every student loads: GET /api/public?what=notices|tricks|plans.
// No sign-in needed, and the response is cached on Vercel's CDN for 5 minutes, so thousands
// of students opening the app cost a handful of Firestore reads, not thousands. That's
// also why an edit in the admin panel can take up to ~5 minutes to show.

const CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=600";

const LOADERS = {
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
    const snap = await adminDb.collection("adminConfig").doc("plans").get();
    return { plans: mergePlans(snap.exists ? snap.data().plans || {} : {}) };
  },
};

export default async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const what = String(req.query?.what || "");
  if (!Object.hasOwn(LOADERS, what)) return res.status(404).json({ error: "Not found" });
  try {
    const data = await LOADERS[what]();
    res.setHeader("Cache-Control", CACHE);
    return res.status(200).json(data);
  } catch (e) {
    console.error(`public ${what} failed:`, e);
    res.setHeader("Cache-Control", "no-store");
    return res.status(500).json({ error: "Couldn't load." });
  }
}
