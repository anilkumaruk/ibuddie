import { adminAuth } from "../../lib/firebaseadmin.js";
import { isAnonymousToken } from "../../lib/guestQuota.js";
import { timingSafeEqual } from "node:crypto";
import { getContact, saveContact, publicContact, sendWeeklyReports, applyWebhook } from "../../lib/whatsappJobs.js";

// WhatsApp updates.
//   POST { action: "get" }                      → the student's saved numbers (Settings)
//   POST { action: "save", studentPhone, studentOptIn, parentPhone, parentOptIn }
//   GET  ?action=weekly                          → Vercel Cron, Sunday evening: parents' weekly
//                                                  report. Needs `Authorization: Bearer CRON_SECRET`.
//   GET  ?action=webhook&key=…&hub.*            → Meta checks the callback URL (verify token)
//   POST ?action=webhook&key=…                   → Meta: delivery statuses and replies (STOP)
//   Both need WHATSAPP_WEBHOOK_SECRET: it's the `key` in the URL and the verify token.

const sameSecret = (given, secret) => {
  const a = Buffer.from(String(given || ""));
  const b = Buffer.from(String(secret || ""));
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
};

export default async function handler(req, res) {
  const action = String(req.query?.action || req.body?.action || "");

  if (action === "webhook") {
    const secret = process.env.WHATSAPP_WEBHOOK_SECRET;
    if (!secret) return res.status(503).json({ error: "webhook not set up" });
    if (!sameSecret(req.query?.key, secret)) return res.status(401).json({ error: "unauthorized" });
    if (req.method === "GET") {
      if (req.query["hub.mode"] !== "subscribe" || !sameSecret(req.query["hub.verify_token"], secret)) return res.status(403).json({ error: "forbidden" });
      res.setHeader("Content-Type", "text/plain");
      return res.status(200).send(String(req.query["hub.challenge"] || ""));
    }
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
    try {
      return res.status(200).json(await applyWebhook(req.body || {}));
    } catch (e) {
      console.error("WhatsApp webhook failed:", e);
      return res.status(500).json({ error: "failed" }); // Meta retries
    }
  }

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
