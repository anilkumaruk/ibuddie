import { auth } from "./Login.jsx";

// Client for /api/feedback (Report a problem, My reports) and the CDN-cached /api/public
// (notices, Trick Bank edits).

export async function callFeedback(action, payload = {}) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token || ""}` },
    body: JSON.stringify({ action, ...payload }),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    // non-JSON (e.g. a Vercel timeout page)
  }
  if (!res.ok) throw new Error(data.error || "Couldn't reach iBuddie. Check your connection and try again.");
  return data;
}

// One request per page load per kind, shared by every component that asks.
const publicCache = {};
export function fetchPublic(what) {
  if (!publicCache[what]) {
    publicCache[what] = fetch(`/api/public?what=${encodeURIComponent(what)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return publicCache[what];
}
