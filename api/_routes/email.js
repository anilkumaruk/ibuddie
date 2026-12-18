import { adminAuth } from "../../lib/firebaseadmin.js";
import { isAnonymousToken } from "../../lib/guestQuota.js";
import { esc } from "../../lib/email.js";
import { syncUser, getPrefs, savePrefs, dailyJob, checkUnsubscribe, unsubscribe } from "../../lib/emailJobs.js";

// Email updates (Resend).
//   POST { action: "sync" }                       → after sign-in / plan change: welcome email
//                                                    once, and any receipt that's due
//   POST { action: "get" } / { action: "save", announcements, weekly }   → Settings
//   GET  ?action=daily                              → Vercel Cron: reminders, receipts catch-up,
//                                                    announcements, weekly summaries (CRON_SECRET)
//   GET/POST ?action=unsubscribe&u=…&t=…            → link in the email, and Gmail's one-click
//                                                    unsubscribe (List-Unsubscribe-Post)

function page(res, status, title, text) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(status).send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;background:#FDF3DC;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1F1A17">
<div style="max-width:480px;margin:60px auto;background:#fff;border-radius:16px;padding:28px">
<div style="font-size:20px;font-weight:800;color:#6B1230;margin-bottom:12px">iBuddie</div>
<h1 style="font-size:20px;margin:0 0 10px">${esc(title)}</h1><p style="line-height:1.6;margin:0 0 18px">${esc(text)}</p>
<a href="https://ai.ibuddie.in" style="color:#6B1230;font-weight:700">Open iBuddie</a></div></body></html>`);
}

export default async function handler(req, res) {
  const action = String(req.query?.action || req.body?.action || "");

  if (action === "unsubscribe") {
    const { u, t } = req.query || {};
    if (!checkUnsubscribe(u, t)) return page(res, 400, "Link not valid", "This unsubscribe link is broken or old. You can turn emails off in iBuddie → Settings → Notifications.");
    try {
      if (u !== "test") await unsubscribe(String(u));
      if (req.method === "POST") return res.status(200).json({ ok: true });
      return page(res, 200, "You're unsubscribed", "You won't get iBuddie announcements or weekly summaries any more. Emails about your account (like plan receipts) still come. You can turn updates back on in Settings → Notifications.");
    } catch (e) {
      console.error("unsubscribe failed:", e);
      return page(res, 500, "Something went wrong", "Please try the link again in a minute.");
    }
  }

  if (action === "daily") {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "unauthorized" });
    try {
      return res.status(200).json(await dailyJob());
    } catch (e) {
      console.error("daily email job failed:", e);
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
  if (isAnonymousToken(decoded)) return res.status(403).json({ error: "Sign in to get emails." });

  try {
    if (action === "sync") return res.status(200).json(await syncUser(decoded));
    if (action === "get") return res.status(200).json({ ...(await getPrefs(decoded.uid)), email: decoded.email || "" });
    if (action === "save") return res.status(200).json({ ...(await savePrefs(decoded.uid, req.body || {})), email: decoded.email || "" });
    return res.status(400).json({ error: "Unknown action" });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error("email route failed:", e);
    return res.status(500).json({ error: "Couldn't do that. Please try again." });
  }
}
