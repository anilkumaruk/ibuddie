import { adminAuth } from "../../lib/firebaseadmin.js";
import { isAnonymousToken } from "../../lib/guestQuota.js";
import { getContact, saveContact, publicContact, sendWeeklyReports } from "../../lib/whatsappJobs.js";

// WhatsApp updates.
//   POST { action: "get" }                      → the student's saved numbers (Settings)
//   POST { action: "save", studentPhone, studentOptIn, parentPhone, parentOptIn }
//   GET  ?action=weekly                          → Vercel Cron, Sunday evening: parents' weekly
//                                                  report. Needs `Authorization: Bearer CRON_SECRET`.

export default async function handler(req, res) {
  const action = String(req.query?.action || req.body?.action || "");

  if (action === "weekly") {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "unauthorized" });
    try {
      return res.status(200).json(await sendWeeklyReports());
    } catch (e) {
      console.error("weekly WhatsApp reports failed:", e);
      return res.status(500).json({ error: "failed" });
    }
  }

  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch {
    return res.status(401).json({ error: "Sign in first." });
  }
  if (isAnonymousToken(decoded)) return res.status(403).json({ error: "Sign in to get WhatsApp updates." });

  try {
    if (action === "get") return res.status(200).json(publicContact(await getContact(decoded.uid)));
    if (action === "save") {
      const saved = await saveContact(decoded.uid, decoded.name || "", req.body || {});
      return res.status(200).json(publicContact(saved));
    }
    return res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error("whatsapp route failed:", e);
    return res.status(500).json({ error: "Couldn't save that. Please try again." });
  }
}
