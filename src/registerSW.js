// The service worker (public/sw.js) keeps a copy of the student app so it opens offline; page
// loads stay network-first, so online visits always get the newest deploy. Registered after load.
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("Service worker not registered:", e));
  });
}
