// Exam Season Pass: one payment (₹999 by default) for a plan — Pro — until a season end date
// the team sets in the admin panel (Plans page). Not a subscription: nothing renews and there
// is nothing to cancel. Sold on the website only (never in the Android app).
//
// Firestore (server-only unless noted):
//   adminConfig/seasonPass   { enabled, price, planId, endsAt, stopDays, title, updatedAt, updatedBy }
//   seasonOrders/{orderId}   { uid, amount, planId, endsAt, status: "created"|"paid", paymentId, createdAt, paidAt }
//   seasonPasses/{uid}       { planId, expiresAt, active, orderId, paymentId, amount, paidAt, name, email, phone }
//   users/{uid}.subscriptions.season — a COPY for the app to show (the client can write
//                            users/{uid}, so the server re-reads seasonPasses/{uid}; see
//                            trustedSubscriptions in lib/collegeLicense.js).
//
// Sales stop `stopDays` before the end date, so nobody pays the full price for a few weeks.

import { PAID_PLAN_IDS } from "./plans.js";

export const SEASON_DEFAULTS = { enabled: false, price: 999, planId: "pro", endsAt: 0, stopDays: 60, title: "Exam Season Pass" };
const DAY = 86400000;

// Admin input → stored config. Throws Error with a readable message.
export function cleanSeasonConfig(input = {}) {
  const price = Number(input.price);
  if (!Number.isInteger(price) || price < 1 || price > 100000) throw new Error("Price must be a whole number of rupees from 1 to 1,00,000.");
  const planId = PAID_PLAN_IDS.includes(input.planId) ? input.planId : "pro";
  const endsAt = Number(input.endsAt);
  if (!Number.isFinite(endsAt) || endsAt <= 0) throw new Error("Set the season end date.");
  const stopDays = Number(input.stopDays);
  if (!Number.isInteger(stopDays) || stopDays < 0 || stopDays > 365) throw new Error("Stop selling must be 0 to 365 days before the end.");
  const title = String(input.title || SEASON_DEFAULTS.title).replace(/\s+/g, " ").trim().slice(0, 40) || SEASON_DEFAULTS.title;
  return { enabled: Boolean(input.enabled), price, planId, endsAt, stopDays, title };
}

export const seasonConfig = (stored) => ({ ...SEASON_DEFAULTS, ...(stored || {}) });

// When sales stop: stopDays before the end date.
export const salesEndAt = (cfg) => cfg.endsAt - cfg.stopDays * DAY;

// Can a student buy the pass right now? → { onSale, reason }
export function saleState(cfg, now = Date.now()) {
  if (!cfg.enabled) return { onSale: false, reason: "off" };
  if (!cfg.endsAt || cfg.endsAt <= now) return { onSale: false, reason: "ended" };
  if (now >= salesEndAt(cfg)) return { onSale: false, reason: "closed" };
  return { onSale: true, reason: null };
}

// What every student may see (GET /api/public?what=plans).
export function publicSeason(stored, now = Date.now()) {
  const cfg = seasonConfig(stored);
  const s = saleState(cfg, now);
  return s.onSale ? { onSale: true, title: cfg.title, price: cfg.price, planId: cfg.planId, endsAt: cfg.endsAt, salesEndAt: salesEndAt(cfg) } : { onSale: false };
}

// The pass record → the subscriptions.season entry activePlanId understands.
export function seasonSubscription(pass) {
  return { active: Boolean(pass.active), planId: pass.planId, expiresAt: pass.expiresAt, source: "season", paidAt: pass.paidAt || null };
}

// Razorpay order signature (Checkout with an order): HMAC-SHA256 of "order_id|payment_id".
export const orderSignatureBody = (orderId, paymentId) => `${orderId}|${paymentId}`;
