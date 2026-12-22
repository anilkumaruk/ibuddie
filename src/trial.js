import { useEffect, useState } from "react";
import { auth } from "./Login.jsx";
import { fetchPublic } from "./supportApi.js";

// Free trial in the app (lib/trial.js, api/_routes/trial.js): whether it's offered, and
// starting it. Website only — callers hide it in the Android app.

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

export function useTrialOffer() {
  const [trial, setTrial] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchPublic("plans").then((d) => alive && setTrial(d?.trial?.on ? d.trial : null));
    return () => { alive = false; };
  }, []);
  return trial;
}

// Resolves { ok, planId, expiresAt }; throws with a readable message (e.g. already used).
export async function startTrial() {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch("/api/trial", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token || ""}` },
    body: JSON.stringify({ action: "start", deviceId: deviceId() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Couldn't start the trial. Please try again.");
  return data;
}
