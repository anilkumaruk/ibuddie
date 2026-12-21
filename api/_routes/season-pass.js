import crypto from "crypto";
import Razorpay from "razorpay";
import { adminAuth, adminDb } from "../../lib/firebaseadmin.js";
import { seasonConfig, saleState, seasonSubscription, orderSignatureBody } from "../../lib/seasonPass.js";

// Exam Season Pass checkout (lib/seasonPass.js). A one-time Razorpay order — separate from
// the monthly subscriptions, their webhook and create/verify-subscription, which this never
// touches. POST { action }:
//
//   order                                  → { orderId, amount, keyId, title }  (must be on sale)
//   verify { orderId, paymentId, signature } → { ok, expiresAt }   checks the signature, then
//                                            asks Razorpay that the payment really is captured
//                                            for this order and amount, then grants the pass
//   sync                                   → { granted }  a payment whose page closed before
//                                            verify ran: the app calls this when it opens, and
//                                            any paid order of this student's is granted
//
// Granting writes seasonPasses/{uid} (the record the server trusts) and a copy in
// users/{uid}.subscriptions.season for the app to show. Safe to repeat for the same payment.

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const text = (v, max = 80) => String(v ?? "").trim().slice(0, max);
const orders = () => adminDb.collection("seasonOrders");

function razorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) throw new HttpError(503, "Payments aren't set up yet. Please try again later.");
  return new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
}

async function getCaller(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in again.");
  let d;
  try { d = await adminAuth.verifyIdToken(token); } catch { throw new HttpError(401, "Your session expired. Please sign in again."); }
  if (d.firebase?.sign_in_provider === "anonymous") throw new HttpError(403, "Sign in to buy the pass.");
  return { uid: d.uid, name: text(d.name, 60), email: text(d.email, 120), phone: text(d.phone_number, 20) };
}

async function loadConfig() {
  const snap = await adminDb.collection("adminConfig").doc("seasonPass").get();
  return seasonConfig(snap.exists ? snap.data() : null);
}

async function order(caller) {
  const cfg = await loadConfig();
  const sale = saleState(cfg);
  if (!sale.onSale) throw new HttpError(409, "The Exam Season Pass isn't on sale right now.");
  const pass = await adminDb.collection("seasonPasses").doc(caller.uid).get();
  if (pass.exists && pass.data().active && pass.data().expiresAt >= cfg.endsAt) throw new HttpError(409, "You already have this season's pass.");

  const amount = cfg.price * 100;
  const o = await razorpay().orders.create({
    amount, currency: "INR", receipt: `season_${caller.uid.slice(0, 20)}_${Date.now().toString(36)}`,
    notes: { uid: caller.uid, kind: "season", endsAt: String(cfg.endsAt) },
  });
  // The price and end date are fixed at order time, so an admin edit mid-checkout can't
  // change what this student paid for.
  await orders().doc(o.id).set({ uid: caller.uid, amount, planId: cfg.planId, endsAt: cfg.endsAt, title: cfg.title, status: "created", createdAt: Date.now(), name: caller.name, email: caller.email, phone: caller.phone });
  return { orderId: o.id, amount, keyId: process.env.RAZORPAY_KEY_ID, title: cfg.title };
}

// Confirms with Razorpay that `paymentId` paid `orderId` in full, capturing it if it's only
// authorised. Returns the payment, or null if it isn't paid.
async function paidPayment(rzp, orderDoc, orderId, paymentId) {
  let p = await rzp.payments.fetch(paymentId);
  if (p.order_id !== orderId || Number(p.amount) !== orderDoc.amount || p.currency !== "INR") return null;
  if (p.status === "authorized") p = await rzp.payments.capture(paymentId, orderDoc.amount, "INR");
  return p.status === "captured" ? p : null;
}

async function grant(orderId, paymentId) {
  const ref = orders().doc(orderId);
  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const o = snap.data();
    const now = Date.now();
    const passRef = adminDb.collection("seasonPasses").doc(o.uid);
    const pass = {
      planId: o.planId, expiresAt: o.endsAt, active: true, orderId, paymentId, amount: o.amount, paidAt: o.paidAt || now,
      name: o.name || "", email: o.email || "", phone: o.phone || "", title: o.title || "Exam Season Pass",
    };
    if (o.status !== "paid") tx.update(ref, { status: "paid", paymentId, paidAt: now });
    tx.set(passRef, pass);
    tx.set(adminDb.collection("users").doc(o.uid), { subscriptions: { season: seasonSubscription(pass) } }, { merge: true });
    return { ok: true, expiresAt: o.endsAt };
  });
}

async function verify(caller, body) {
  const orderId = text(body.orderId, 60);
  const paymentId = text(body.paymentId, 60);
  const signature = text(body.signature, 200);
  if (!orderId || !paymentId || !signature) throw new HttpError(400, "Missing payment details.");
  const expected = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "").update(orderSignatureBody(orderId, paymentId)).digest("hex");
  if (expected.length !== signature.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
    throw new HttpError(400, "We couldn't confirm that payment. If money was taken, contact us and we'll sort it out.");
  }
  const snap = await orders().doc(orderId).get();
  if (!snap.exists || snap.data().uid !== caller.uid) throw new HttpError(404, "That order isn't yours.");
  const paid = await paidPayment(razorpay(), snap.data(), orderId, paymentId);
  if (!paid) throw new HttpError(402, "The payment hasn't gone through yet. If money was taken, it will be added within a few minutes.");
  return grant(orderId, paymentId);
}

async function sync(caller) {
  const since = Date.now() - 3 * 86400000;
  const snap = await orders().where("uid", "==", caller.uid).limit(20).get();
  const open = snap.docs.filter((d) => d.data().status === "created" && d.data().createdAt > since);
  if (!open.length) return { granted: false };
  const rzp = razorpay();
  for (const d of open) {
    const list = await rzp.orders.fetchPayments(d.id).catch(() => ({ items: [] }));
    for (const p of list.items || []) {
      if (p.status !== "captured" && p.status !== "authorized") continue;
      const paid = await paidPayment(rzp, d.data(), d.id, p.id).catch(() => null);
      if (paid) { await grant(d.id, p.id); return { granted: true }; }
    }
  }
  return { granted: false };
}

const ACTIONS = { order, verify, sync };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body || {};
  if (!Object.hasOwn(ACTIONS, String(body.action))) return res.status(400).json({ error: "Unknown action" });
  try {
    const caller = await getCaller(req);
    return res.status(200).json(await ACTIONS[body.action](caller, body));
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(`season-pass ${body.action} failed:`, err?.error?.description || err.message);
    return res.status(500).json({ error: "Something went wrong. If money was taken, it will be added within a few minutes." });
  }
}
