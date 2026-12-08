// The service worker (public/sw.js) only serves an offline page when there's no network; it
// never caches the app or the API. Registered after load so it doesn't slow the first paint.
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("Service worker not registered:", e));
  });
}
