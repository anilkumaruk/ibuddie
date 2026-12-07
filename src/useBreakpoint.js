import { useState, useEffect } from "react";

// "mobile" < 640 px ≤ "tablet" < 1024 px ≤ "laptop" (REDESIGN_SPEC.md §2).
const q = (w) => (w < 640 ? "mobile" : w < 1024 ? "tablet" : "laptop");

export function useBreakpoint() {
  const [bp, setBp] = useState(() => q(window.innerWidth));
  useEffect(() => {
    const f = () => setBp(q(window.innerWidth));
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  return bp;
}

// The on-screen keyboard (REDESIGN_SPEC.md §2). Returns the visible viewport height and
// whether a keyboard is covering part of the page, so the app can shrink to fit above it and
// hide the bottom tab bar while typing.
export function useVisualViewport() {
  const read = () => {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    // Pinch-zoom also shrinks the visual viewport; only count it as a keyboard at normal zoom.
    return { height, keyboardOpen: window.innerHeight - height > 150 && (!vv || vv.scale < 1.05) };
  };
  const [state, setState] = useState(read);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const f = () => setState(read());
    vv.addEventListener("resize", f);
    return () => vv.removeEventListener("resize", f);
  }, []);
  return state;
}

// True when the window is at least `min` px wide — e.g. the Doubt Desk's right context panel,
// which only appears at ≥ 1280 px (REDESIGN_SPEC.md §7).
export function useMinWidth(min) {
  const [ok, setOk] = useState(() => window.innerWidth >= min);
  useEffect(() => {
    const f = () => setOk(window.innerWidth >= min);
    window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, [min]);
  return ok;
}
