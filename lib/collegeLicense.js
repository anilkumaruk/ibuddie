// College plans: a college pays iBuddie for a number of student seats on one plan (Starter,
// Pro or Elite) for a period, collects the fee from its students itself, and hands out a
// college code. A student who enters the code gets that plan until the end date.
//
// Server-only collections (the client can't read or write them):
//   collegeLicenses/{id}   { name, city, planId, seats, used, startsAt, expiresAt, status,
//                            feePerStudent, payments[], code, contact…, notes, createdAt, createdBy }
//   licenseCodes/{CODE}    { licenseId }                 — code lookup, one live code per licence
//   licenseSeats/{uid}     { licenseId, planId, expiresAt, active, collegeName, name, email, phone, joinedAt }
//   licenseAttempts/{uid}  { day, failed }               — wrong-code limit per student per day
//
// users/{uid}.subscriptions.college is a COPY of the seat so the app can show the plan
// without another request. The client can write users/{uid}, so the server never trusts that
// copy: whenever it's present the server re-reads licenseSeats/{uid} (trustedSubscriptions).

import { PAID_PLAN_IDS } from "./plans.js";
import { seasonSubscription } from "./seasonPass.js";
import { trialSubscription } from "./trial.js";

export const LICENSE_STATUSES = ["active", "paused"];
export const MAX_SEATS = 20000;
export const MAX_FEE = 100000;
export const MAX_PAYMENTS = 200;
export const MAX_FAILED_CODES_PER_DAY = 10;
const DAY = 86400000;

// No 0/O, 1/I/L — codes are read out in classrooms and typed on phones.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

// Web Crypto (Node 18+ and browsers), so the admin page can import this file too.
function secureIndex(n) {
  const limit = 256 - (256 % n); // reject the top bytes so every letter is equally likely
  const buf = new Uint8Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
}

export function newLicenseCode(rand = secureIndex) {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[rand(ALPHABET.length)];
  return s;
}

export function normalizeLicenseCode(raw) {
  return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
}

// "ABCD2345" → "ABCD-2345", easier to read aloud.
export const prettyCode = (code) => (code && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code || "");

class LicenseError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function wholeNumber(v, label, min, max) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new LicenseError(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

function time(v, label) {
  const n = typeof v === "string" && !/^\d+$/.test(v) ? Date.parse(v) : Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new LicenseError(`${label} is not a valid date.`);
  return n;
}

// Validates what the admin typed. `used` is how many seats are taken now (seats can't go below it).
export function cleanLicense(input = {}, { used = 0 } = {}) {
  const name = text(input.name, 80);
  if (name.length < 2) throw new LicenseError("Enter the college name.");
  if (!PAID_PLAN_IDS.includes(input.planId)) throw new LicenseError("Choose Starter, Pro or Elite.");
  const seats = wholeNumber(input.seats, "Seats", 1, MAX_SEATS);
  if (seats < used) throw new LicenseError(`${used} students have already joined, so seats can't be fewer than ${used}. Remove students first.`);
  const startsAt = time(input.startsAt, "Start date");
  const expiresAt = time(input.expiresAt, "End date");
  if (expiresAt <= startsAt) throw new LicenseError("The end date must be after the start date.");
  if (expiresAt - startsAt > 3 * 366 * DAY) throw new LicenseError("A college plan can last at most 3 years.");
  const fee = input.feePerStudent === "" || input.feePerStudent == null ? 0 : Number(input.feePerStudent);
  if (!Number.isFinite(fee) || fee < 0 || fee > MAX_FEE) throw new LicenseError(`Fee per student must be between ₹0 and ₹${MAX_FEE}.`);
  const status = input.status == null ? "active" : input.status;
  if (!LICENSE_STATUSES.includes(status)) throw new LicenseError("Status must be active or paused.");
  return {
    name, city: text(input.city, 60), planId: input.planId, seats, startsAt, expiresAt,
    feePerStudent: Math.round(fee * 100) / 100, status,
    contactName: text(input.contactName, 60), contactPhone: text(input.contactPhone, 20),
    contactEmail: text(input.contactEmail, 100).toLowerCase(), notes: text(input.notes, 500),
  };
}

export function cleanPayment(input = {}, now = Date.now()) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e8) throw new LicenseError("Enter the amount received.");
  return {
    amount: Math.round(amount * 100) / 100,
    date: input.date ? time(input.date, "Payment date") : now,
    method: text(input.method, 30) || "Bank transfer",
    note: text(input.note, 200),
  };
}

// What the admin list shows: active | paused | upcoming | expired.
export function licenseState(lic, now = Date.now()) {
  if (lic.status === "paused") return "paused";
  if (now >= lic.expiresAt) return "expired";
  if (now < lic.startsAt) return "upcoming";
  return "active";
}

export function licenseBilling(lic) {
  const due = Math.round((Number(lic.seats) || 0) * (Number(lic.feePerStudent) || 0) * 100) / 100;
  const paid = Math.round((lic.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0) * 100) / 100;
  return { due, paid, balance: Math.round((due - paid) * 100) / 100 };
}

// Why a student can't join this licence right now, or null if they can.
export function redeemBlock(lic, now = Date.now()) {
  if (!lic) return "That college code isn't valid. Check it with your college.";
  const state = licenseState(lic, now);
  if (state === "paused") return `${lic.name}'s iBuddie plan is paused. Please ask your college.`;
  if (state === "expired") return `${lic.name}'s iBuddie plan has ended. Please ask your college.`;
  if (state === "upcoming") return `${lic.name}'s iBuddie plan starts on ${new Date(lic.startsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}.`;
  if ((Number(lic.used) || 0) >= lic.seats) return `All ${lic.seats} seats on ${lic.name}'s plan are taken. Please ask your college to add seats.`;
  return null;
}

// The seat record and its copy on users/{uid}.subscriptions.college.
export function seatFields(lic) {
  return { licenseId: lic.id, planId: lic.planId, expiresAt: lic.expiresAt, active: lic.status === "active", collegeName: lic.name };
}

export function collegeSubscription(seat) {
  if (!seat) return { active: false, expiresAt: 0 };
  return {
    active: Boolean(seat.active), expiresAt: Number(seat.expiresAt) || 0, planId: seat.planId,
    licenseId: seat.licenseId, collegeName: seat.collegeName || "", source: "college",
  };
}

// Replaces the client-written subscriptions.college with the server's seat (or removes it),
// and subscriptions.season with the server's Exam Season Pass (lib/seasonPass.js). Each
// reader is only called when its copy is present, so other students cost no extra read.
// readPass may be omitted by callers that don't care about passes; then the copy is dropped.
// Same for readTrial and subscriptions.trial (trials/{uid}, lib/trial.js).
export async function trustedSubscriptions(subscriptions = {}, readSeat, readPass, readTrial) {
  const subs = { ...(subscriptions || {}) };
  const dataOf = (snap) => (snap && typeof snap.data === "function" ? (snap.exists ? snap.data() : null) : snap);
  if (subs.college) {
    const data = dataOf(await readSeat());
    if (data && PAID_PLAN_IDS.includes(data.planId)) subs.college = collegeSubscription(data);
    else delete subs.college;
  }
  if (subs.season) {
    const pass = readPass ? dataOf(await readPass()) : null;
    if (pass && PAID_PLAN_IDS.includes(pass.planId)) subs.season = seasonSubscription(pass);
    else delete subs.season;
  }
  if (subs.trial) {
    const rec = readTrial ? dataOf(await readTrial()) : null;
    if (rec && PAID_PLAN_IDS.includes(rec.planId)) subs.trial = trialSubscription(rec);
    else delete subs.trial;
  }
  return subs;
}

export function failedAttemptsToday(doc, dayKey) {
  return doc && doc.day === dayKey ? Number(doc.failed) || 0 : 0;
}
