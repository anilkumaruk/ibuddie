import { createHash } from "node:crypto";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { trialConfig, trialIdentity, cleanDeviceId, trialRecord, trialSubscription, isNewAccount } from "../../lib/trial.js";
import { trustedSubscriptions } from "../../lib/collegeLicense.js";
import { activePlanId } from "../../lib/plans.js";

// Free trial (lib/trial.js). POST { action: "start", deviceId } → { ok, planId, expiresAt }.
// The app calls it on a new account's first login. Only accounts created in the last
// NEW_ACCOUNT_DAYS qualify. Once per account, per email (or phone for phone logins) and per device — all three are
// checked and claimed in one transaction, so two tabs can't both start one.

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const hash = (value) => createHash("sha256").update(`ibuddie-trial:${value}`).digest("hex");

async function getCaller(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in again.");
  let d;
  try { d = await adminAuth.verifyIdToken(token); } catch { throw new HttpError(401, "Your session expired. Please sign in again."); }
  if (d.firebase?.sign_in_provider === "anonymous") throw new HttpError(403, "Sign in to start your free trial.");
  // The account record, not the token, says which email / phone this is.
  const u = await adminAuth.getUser(d.uid);
  return { uid: d.uid, name: String(u.displayName || "").slice(0, 60), email: String(u.email || "").slice(0, 120), phone: String(u.phoneNumber || "").slice(0, 20), identity: trialIdentity({ email: u.email, phone_number: u.phoneNumber }), createdAt: Date.parse(u.metadata?.creationTime || "") || 0 };
}

async function start(caller, body) {
  const deviceId = cleanDeviceId(body.deviceId);
  if (!deviceId) throw new HttpError(400, "Please refresh the page and try again.");
  if (!isNewAccount(caller.createdAt)) throw new HttpError(409, "The free trial is for new accounts.");
  if (!caller.identity) throw new HttpError(403, "Add an email or phone number to your account to start the trial.");
  const cfgSnap = await adminDb.collection("adminConfig").doc("trial").get();
  const cfg = trialConfig(cfgSnap.exists ? cfgSnap.data() : null);
  if (!cfg.enabled) throw new HttpError(409, "The free trial isn't available right now.");

  const uid = caller.uid;
  const trialRef = adminDb.collection("trials").doc(uid);
  const claimRef = adminDb.collection("trialClaims").doc(hash(caller.identity));
  const deviceRef = adminDb.collection("trialDevices").doc(hash(`device:${deviceId}`));
  const userRef = adminDb.collection("users").doc(uid);

  return adminDb.runTransaction(async (tx) => {
    const [trial, claim, device, user] = await Promise.all([tx.get(trialRef), tx.get(claimRef), tx.get(deviceRef), tx.get(userRef)]);
    if (trial.exists) throw new HttpError(409, "You've already used your free trial.");
    if (claim.exists) throw new HttpError(409, caller.identity.startsWith("phone:") ? "This phone number has already had a free trial." : "This email has already had a free trial.");
    if (device.exists) throw new HttpError(409, "This device has already had a free trial.");
    const subs = await trustedSubscriptions(user.exists ? user.data().subscriptions : {}, () => tx.get(adminDb.collection("licenseSeats").doc(uid)), () => tx.get(adminDb.collection("seasonPasses").doc(uid)));
    if (activePlanId(subs) !== "free") throw new HttpError(409, "You're already on a paid plan.");

    const now = Date.now();
    const rec = trialRecord(cfg, now);
    tx.set(trialRef, { ...rec, name: caller.name, email: caller.email, phone: caller.phone, claim: claimRef.id, device: deviceRef.id });
    tx.set(claimRef, { uid, at: now });
    tx.set(deviceRef, { uid, at: now });
    tx.set(userRef, { subscriptions: { trial: trialSubscription(rec) } }, { merge: true });
    return { ok: true, planId: rec.planId, expiresAt: rec.expiresAt };
  });
}

const ACTIONS = { start };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body || {};
  if (!Object.hasOwn(ACTIONS, String(body.action))) return res.status(400).json({ error: "Unknown action" });
  try {
    const caller = await getCaller(req);
    return res.status(200).json(await ACTIONS[body.action](caller, body));
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(`trial ${body.action} failed:`, err.message);
    return res.status(500).json({ error: "Couldn't start the trial. Please try again." });
  }
}
