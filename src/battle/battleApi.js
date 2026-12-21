import { useEffect, useRef, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "../Login.jsx";

// Client for /api/battle (api/_routes/battle.js) and the live battle doc.
//
// Server and phone clocks can differ by seconds, and timers must agree with the server, so
// every reply carries serverNow and we keep the difference (serverTime() = phone time + it).

let offset = 0;
export const serverTime = () => Date.now() + offset;

export async function callBattle(action, payload = {}) {
  const token = await auth.currentUser?.getIdToken();
  const sent = Date.now();
  const res = await fetch("/api/battle", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token || ""}` },
    body: JSON.stringify({ action, ...payload }),
  });
  let data = {};
  try { data = await res.json(); } catch { /* not JSON (a timeout page) */ }
  if (data.serverNow) offset = data.serverNow - Math.round((sent + Date.now()) / 2);
  if (!res.ok) {
    const err = new Error(data.error || `Server error (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// The battle doc, live. Uses a Firestore listener (needs the battles read rule — see
// lib/battle.js BATTLE_RULE); if the rule isn't there yet, asks the server every 1.5 s instead.
export function useLiveBattle(id) {
  const [battle, setBattle] = useState(null);
  const [error, setError] = useState(null);
  const poll = useRef(0);
  useEffect(() => {
    if (!id) { setBattle(null); return undefined; }
    let stop = false;
    let unsub = () => {};
    const startPolling = () => {
      const tick = async () => {
        if (stop) return;
        try { const r = await callBattle("get", { id }); if (!stop) setBattle(r.battle); } catch (e) { if (!stop) setError(e.message); }
        if (!stop) poll.current = setTimeout(tick, 1500);
      };
      tick();
    };
    try {
      unsub = onSnapshot(doc(db, "battles", id), (snap) => {
        if (snap.exists()) setBattle({ id: snap.id, ...snap.data() });
      }, () => { unsub(); startPolling(); });
    } catch {
      startPolling();
    }
    return () => { stop = true; unsub(); clearTimeout(poll.current); };
  }, [id]);
  return { battle, error };
}

// Re-renders every `ms` (for countdowns).
export function useTicker(ms = 200, on = true) {
  const [, setN] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms, on]);
}
