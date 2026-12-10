import { useEffect, useState } from "react";

// True while the browser thinks it has a connection. Offline, the app still opens from the
// service worker's copy (public/sw.js), but anything that needs the server (asking a doubt,
// voice, diagrams) can't work, so the UI uses this to say so instead of failing.
export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
