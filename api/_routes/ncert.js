// POST /api/ncert { question, subject } → { sections: [{ label, text, score }] }
// Server-to-server only (X-Usage-Key, lib/usageKey.js): /api/ask fetches the NCERT sections
// for a doubt while the allowance check runs. The textbook text never goes to a browser.
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "../../lib/firebaseadmin.js";
import { USAGE_KEY_HEADER } from "../../lib/guestQuota.js";
import { usageKeyValid } from "../../lib/usageKey.js";
import { findSections, sectionLabel } from "../../lib/ncert.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  res.setHeader("Cache-Control", "no-store");
  if (!usageKeyValid(req.headers[USAGE_KEY_HEADER.toLowerCase()])) return res.status(403).json({ error: "forbidden" });

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const question = String(body?.question || "").slice(0, 4000);
  const subject = String(body?.subject || "");
  try {
    const sections = await findSections(adminDb, { question, subject, toVector: (v) => FieldValue.vector(v) });
    return res.status(200).json({ sections: sections.map((s) => ({ ...s, label: sectionLabel(s) })) });
  } catch (e) {
    // Grounding is optional: the doubt is still answered without it.
    console.error("[ncert] lookup failed:", e.message);
    return res.status(200).json({ sections: [] });
  }
}
