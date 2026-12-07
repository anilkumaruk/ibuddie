import Razorpay from "razorpay";
import { PAID_PLAN_IDS } from "../../lib/plans.js";
import { razorpayPlanFor } from "../_admin/plans.js";

// Starts a Razorpay subscription for a paid plan (starter | pro | elite). The Razorpay plan
// for the plan's current price is looked up — or created on first use — from
// adminConfig/plans (see api/_admin/plans.js), so changing a price in the admin panel needs
// no env var or dashboard step.
export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const { tier, uid } = req.body || {};
  if (!PAID_PLAN_IDS.includes(tier) || !uid) {
    return res.status(400).json({ error: "Invalid plan or missing uid" });
  }

  let planId;
  try {
    ({ planId } = await razorpayPlanFor(tier));
  } catch (err) {
    console.error("Razorpay plan lookup failed:", err.message);
    return res.status(err.status || 500).json({ error: "Payments aren't set up for this plan yet. Please try again later." });
  }

  const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });

  try {
    // total_count is required by Razorpay even for "indefinite" billing — 120 months
    // (10 years) of monthly cycles effectively means "bill until cancelled" for our purposes.
    // notes.uid/tier is how the webhook later knows which Firestore user + plan this is for.
    const subscription = await razorpay.subscriptions.create({
      plan_id: planId,
      customer_notify: 1,
      total_count: 120,
      notes: { uid, tier },
    });
    res.status(200).json({ subscriptionId: subscription.id });
  } catch (err) {
    console.error("Razorpay subscription creation failed:", err);
    res.status(500).json({ error: "Could not create subscription" });
  }
}
