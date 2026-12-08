// Server-side enforcement of the guest (Firebase anonymous) question allowance.
//
// Runs on the Node runtime because it needs firebase-admin: api/ask.js streams from the
// Edge runtime, where the Admin SDK can't run, so it calls this endpoint instead of
// verifying and counting itself. The count is keyed by the anonymous user's Firebase uid
// and lives server-side, so clearing localStorage or reloading doesn't reset it.
//
// Signed-in (Google / Email / Phone) users are verified and waved straight through here.
// Every AI endpoint now enforces allowances — guests' included — through /api/usage
// (lib/usage.js); this route remains for the "usage" cost log and older app versions.
import crypto from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { istDateKey, usageModel } from "../../lib/adminOps.js";
import {
  GUEST_FREE_QUESTIONS,
  readBearerToken,
  isAnonymousToken,
  guestQuota,
  consumeGuestQuestion,
  USAGE_KEY_HEADER,
  USAGE_KEY_PREFIX,
} from "../../lib/guestQuota.js";

// Both actions are safe to expose to the browser: "status" only reads, and "consume" only
// ever moves the count up. There is deliberately no action that lowers it — that would let
// a guest call this endpoint with their own token and reset themselves.
//
// "usage" is different: api/ask.js reports each answered question's token counts so the
// admin panel can show questions per day and estimated AI spend. Only ask.js may call it —
// it must send a key derived from ANTHROPIC_API_KEY, which the browser never sees.
const VALID_ACTIONS = new Set(["consume", "status", "usage"]);

function parseBody(body) {
  if (typeof body !== "string") return body || {};
  try {
    return JSON.parse(body);
  } catch {
    return {};
  }
}

function readAction(body) {
  const action = parseBody(body)?.action;
  return VALID_ACTIONS.has(action) ? action : "status";
}

function usageKeyValid(header) {
  const secret = process.env.ANTHROPIC_API_KEY;
  if (!secret || typeof header !== "string") return false;
  const expected = crypto.createHash("sha256").update(`${USAGE_KEY_PREFIX}${secret}`).digest();
  const given = Buffer.from(header, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// usageDaily/{IST date}: { questions, guests, models: { haiku: { q, in, out }, … } }.
// One write per answered question.
async function recordUsage(body, guest) {
  const clamp = (v, max) => Math.min(Math.max(Math.floor(Number(v) || 0), 0), max);
  const model = usageModel(body.model);
  const inc = (n) => FieldValue.increment(n);
  const date = istDateKey();
  await adminDb.collection("usageDaily").doc(date).set({
    date,
    questions: inc(1),
    guests: inc(guest ? 1 : 0),
    models: { [model]: { q: inc(1), in: inc(clamp(body.in, 2_000_000)), out: inc(clamp(body.out, 200_000)) } },
    updatedAt: Date.now(),
  }, { merge: true });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const token = readBearerToken(req.headers.authorization);
  if (!token) {
    return res.status(401).json({ error: "missing_token" });
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (e) {
    console.error("Guest quota: ID token rejected:", e.code || e.message);
    return res.status(401).json({ error: "invalid_token" });
  }

  const action = readAction(req.body);

  if (action === "usage") {
    if (!usageKeyValid(req.headers[USAGE_KEY_HEADER.toLowerCase()])) return res.status(403).json({ error: "forbidden" });
    try {
      await recordUsage(parseBody(req.body), isAnonymousToken(decoded));
      return res.status(200).json({ ok: true });
    } catch (e) {
      console.error("Usage log failed:", e.message);
      return res.status(503).json({ error: "usage_unavailable" });
    }
  }

  if (!isAnonymousToken(decoded)) {
    return res.status(200).json({ guest: false, granted: true });
  }

  const ref = adminDb.collection("guestUsage").doc(decoded.uid);

  try {
    // A transaction (rather than a plain increment) so two questions fired at once can't
    // both read the same stale count and both slip through.
    const quota = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const used = snap.exists ? snap.data().used : 0;

      if (action === "status") return guestQuota(used);

      const next = consumeGuestQuestion(used);
      if (!next.consumed) return next; // refused — nothing changed, so don't spend a write

      tx.set(ref, { used: next.used, updatedAt: Date.now() }, { merge: true });
      return next;
    });

    return res.status(200).json({
      guest: true,
      limit: GUEST_FREE_QUESTIONS,
      used: quota.used,
      remaining: quota.remaining,
      // For "consume", granted means this attempt actually spent a question. For "status"
      // it means there is at least one left to spend.
      granted: action === "consume" ? !!quota.consumed : quota.granted,
    });
  } catch (e) {
    console.error("Guest quota: Firestore transaction failed:", e.message);
    return res.status(503).json({ error: "quota_unavailable" });
  }
}
