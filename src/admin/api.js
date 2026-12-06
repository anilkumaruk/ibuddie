import { auth } from "../Login.jsx";

// Client for /api/admin — sends the Firebase ID token; the server checks ADMIN_EMAILS.
export async function callAdmin(action, payload = {}) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch("/api/admin", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token || ""}` },
    body: JSON.stringify({ action, ...payload }),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    // non-JSON (e.g. a Vercel timeout page) — fall through to the generic message
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `Server error (${res.status})`), { status: res.status });
  return data;
}

export function fmtBytes(n) {
  if (!n) return "0 MB";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

export function fmtDuration(sec) {
  if (!sec) return "–";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}h ${m}m` : `${m}:${r}`;
}
