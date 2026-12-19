import { useEffect, useRef } from "react";

// Makes the phone's Back button (and the browser's) close a popup instead of leaving the page.
// While `open` is true we add one history entry with the same URL; Back removes it and we call
// onClose. If the popup closes some other way (its X, a link inside it), we remove our entry
// ourselves so Back doesn't need an extra press later.
//
// That clean-up "back" is not a user action, so it must not close anything or reach the
// router. `pending` counts those, and a popup opening meanwhile waits for them to finish
// (otherwise our own back would land on, and close, the new popup).
const pending = { backs: 0, queue: [] };
let installed = false;

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener(
    "popstate",
    (e) => {
      if (pending.backs === 0) return;
      pending.backs -= 1;
      e.stopImmediatePropagation(); // our own clean-up: the URL didn't change, so the router needn't know
      if (pending.backs === 0) pending.queue.splice(0).forEach((fn) => fn());
    },
    true
  );
}

export function useBackToClose(open, onClose) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === "undefined") return undefined;
    install();
    const key = Math.random().toString(36).slice(2);
    let alive = true;
    let pushed = false;
    let popped = false;

    const push = () => {
      if (!alive) return;
      // Keep the router's own state (its index and key) so it treats this as the same page.
      window.history.pushState({ ...(window.history.state || {}), ibOverlay: key }, "");
      pushed = true;
    };
    if (pending.backs > 0) pending.queue.push(push);
    else push();

    const onPop = () => {
      if (!pushed || popped) return;
      if (window.history.state?.ibOverlay === key) return; // a popup above this one closed
      popped = true;
      closeRef.current?.();
    };
    window.addEventListener("popstate", onPop);

    return () => {
      alive = false;
      window.removeEventListener("popstate", onPop);
      // Closed by its X (not by Back), and our entry is still the current one: take it away.
      if (pushed && !popped && window.history.state?.ibOverlay === key) {
        pending.backs += 1;
        window.history.back();
      }
    };
  }, [open]);
}
