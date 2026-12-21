import { useEffect, useState } from "react";
import { auth } from "./Login.jsx";
import { fetchPublic } from "./supportApi.js";

// Exam Season Pass in the app (lib/seasonPass.js, api/_routes/season-pass.js): whether it's
// on sale, and the one-time Razorpay checkout. Website only — callers hide it in the Android app.

const PENDING = "ib-season-order";

export function useSeasonPass() {
  const [season, setSeason] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchPublic("plans").then((d) => alive && setSeason(d?.seasonPass?.onSale ? d.seasonPass : null));
    return () => { alive = false; };
  }, []);
  return season;
}

async function call(action, payload = {}) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch("/api/season-pass", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token || ""}` },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function loadCheckout() {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

// Opens checkout. Resolves { ok: true, expiresAt } when the pass is granted, { ok: false }
// when the student closes checkout. Throws with a readable message otherwise.
export async function buySeasonPass({ name, color }) {
  if (!(await loadCheckout())) throw new Error("Couldn't load the payment page. Check your connection and try again.");
  const o = await call("order");
  localStorage.setItem(PENDING, String(Date.now()));
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: o.keyId,
      order_id: o.orderId,
      amount: o.amount,
      currency: "INR",
      name: `iBuddie ${o.title}`,
      description: "One-time payment · no auto-renewal",
      prefill: { name: name || "" },
      theme: { color },
      handler: async (r) => {
        try {
          const v = await call("verify", { orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature });
          localStorage.removeItem(PENDING);
          resolve({ ok: true, expiresAt: v.expiresAt });
        } catch (e) {
          reject(e);
        }
      },
      modal: { ondismiss: () => resolve({ ok: false }) },
    });
    rzp.open();
  });
}

// If a checkout closed before it was confirmed, ask the server to check it with Razorpay.
// Only calls the server when this browser started a checkout. Resolves true when granted.
export async function syncSeasonPass() {
  const started = Number(localStorage.getItem(PENDING)) || 0;
  if (!started) return false;
  if (Date.now() - started > 3 * 86400000) { localStorage.removeItem(PENDING); return false; }
  try {
    const r = await call("sync");
    if (r.granted) localStorage.removeItem(PENDING);
    return Boolean(r.granted);
  } catch {
    return false;
  }
}
