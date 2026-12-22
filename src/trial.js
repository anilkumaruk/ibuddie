import { auth } from "./Login.jsx";

// Free trial in the app (lib/trial.js, api/_routes/trial.js): started automatically on a new
// account's first login. The server decides (switched on in Admin, new account, and the
// account, email/phone and device never had one); this only asks once per account.

const KEY = "ib-device";
const COOKIE = "ib_dev";
const VALID = /^[A-Za-z0-9_-]{16,64}$/;

// A random id for this browser, kept in both localStorage and a year-long cookie so clearing
// one of them doesn't make a "new device". The server only stores its hash.
export function deviceId() {
  let id = "";
  try { id = localStorage.getItem(KEY) || ""; } catch { /* storage blocked */ }
  if (!VALID.test(id)) id = (document.cookie.match(/(?:^|;\s*)ib_dev=([A-Za-z0-9_-]+)/) || [])[1] || "";
  if (!VALID.test(id)) {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  try { localStorage.setItem(KEY, id); } catch { /* storage blocked */ }
  document.cookie = `${COOKIE}=${id}; max-age=${400 * 86400}; path=/; SameSite=Lax; Secure`;
  return id;
}

const NEW_ACCOUNT_MS = 3 * 86400000; // matches NEW_ACCOUNT_DAYS in lib/trial.js
const askedKey = (uid) => `ib-trial-asked-${uid}`;

// Resolves { planId, expiresAt } when a trial was just started, else null. Never throws.
// Skips the server for older accounts and for accounts it already answered.
export async function maybeStartTrial() {
  const u = auth.currentUser;
  if (!u || u.isAnonymous) return null;
  const created = Date.parse(u.metadata?.creationTime || "") || 0;
  if (!created || Date.now() - created > NEW_ACCOUNT_MS) return null;
  try { if (localStorage.getItem(askedKey(u.uid))) return null; } catch { /* storage blocked */ }
  try {
    const token = await u.getIdToken();
    const res = await fetch("/api/trial", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: "start", deviceId: deviceId() }),
    });
    // A definite answer (started, or not eligible) is remembered; a network or server
    // error is retried on the next visit.
    if (res.ok || res.status === 409 || res.status === 403) {
      try { localStorage.setItem(askedKey(u.uid), "1"); } catch { /* storage blocked */ }
    }
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok ? { planId: data.planId, expiresAt: data.expiresAt } : null;
  } catch {
    return null;
  }
}
