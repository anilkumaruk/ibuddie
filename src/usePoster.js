import { useState, useEffect } from "react";
import { fetchPublic } from "./supportApi.js";

// The home poster from the admin panel (lib/poster.js): which posters this student is done
// with (started a chat or closed it) is kept in localStorage, so a new poster shows again and
// nothing is written per student. The card itself is HomePoster.jsx.

const DONE_KEY = "ibuddie_posters_done";

const readDone = () => {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) || "[]");
  } catch {
    return [];
  }
};

export function markPosterDone(id) {
  if (!id) return;
  const ids = readDone();
  if (ids.includes(id)) return;
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify([...ids, id].slice(-30)));
  } catch {
    // private mode / storage full: it just shows again next time
  }
}

// The live poster, or null once this student is done with it.
export function usePoster() {
  const [poster, setPoster] = useState(null);
  useEffect(() => {
    let live = true;
    fetchPublic("poster").then((d) => {
      const p = d?.poster;
      if (live && p?.url && !readDone().includes(p.id)) setPoster(p);
    });
    return () => { live = false; };
  }, []);
  const done = (id) => {
    markPosterDone(id);
    setPoster((p) => (p && p.id === id ? null : p));
  };
  return [poster, done];
}
