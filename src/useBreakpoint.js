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
