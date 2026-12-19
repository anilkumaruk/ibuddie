import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { T } from "../theme.js";

// Small animation helpers shared by the app (styles in src/motion.css). Every one of them does
// nothing fancy for people who turned on "Reduce motion": numbers show at once, no confetti.

export const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

// A number that counts up from 0 when it first shows (and glides to new values after that).
// Text around the number is kept: "72%" counts 0% → 72%, "3/10" counts the first number only.
export function CountUp({ value, duration = 900 }) {
  const text = String(value ?? "");
  const m = text.match(/-?\d+(\.\d+)?/);
  const target = m ? Number(m[0]) : null;
  const [shown, setShown] = useState(() => (target == null || reducedMotion() ? target : 0));
  const from = useRef(target == null || reducedMotion() ? target : 0);

  useEffect(() => {
    if (target == null) return undefined;
    if (reducedMotion()) { setShown(target); from.current = target; return undefined; }
    const start = performance.now();
    const a = from.current ?? 0;
    let raf = 0;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = a + (target - a) * eased;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = target; };
  }, [target, duration]);

  if (target == null) return text;
  const decimals = m[1] ? m[1].length - 1 : 0;
  const num = Number(shown ?? target).toFixed(decimals);
  return text.slice(0, m.index) + num + text.slice(m.index + m[0].length);
}

// Grey placeholder bars with a moving shine, shown while something loads.
export function Skeleton({ lines = 3, style }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, width: "100%", ...style }} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="ib-skeleton" style={{ height: i === 0 ? 18 : 12, width: i === 0 ? "55%" : i === lines - 1 ? "70%" : "100%", borderRadius: 8 }} />
      ))}
    </div>
  );
}

// The moving highlight behind the active menu item: it slides from the old item to the new one.
// `containerRef` wraps the items; the active one carries data-active="true".
export function useSlidingHighlight(containerRef, deps) {
  const [box, setBox] = useState(null);
  useLayoutEffect(() => {
    const el = containerRef.current?.querySelector('[data-active="true"]');
    if (!el) { setBox(null); return; }
    setBox({ top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, height: el.offsetHeight });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return box;
}

// Confetti burst from the top of the screen. No library: one canvas, removed when done.
const COLOURS = [T.gold, T.brand.gold, T.brand.maroonBright, T.green, T.blue, T.plum, "#F28C28"];
export function confetti({ count = 110, duration = 2200 } = {}) {
  if (typeof document === "undefined" || reducedMotion()) return;
  const canvas = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100%", height: "100%", pointerEvents: "none", zIndex: "200" });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const bits = Array.from({ length: count }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3,
    y: H * 0.25,
    vx: (Math.random() - 0.5) * 12,
    vy: -Math.random() * 11 - 4,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 4,
    rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
    c: COLOURS[Math.floor(Math.random() * COLOURS.length)],
  }));
  const start = performance.now();
  const frame = (now) => {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, t - duration * 0.6) / (duration * 0.4));
    for (const b of bits) {
      b.vy += 0.32; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot); ctx.fillStyle = b.c;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); ctx.restore();
    }
    if (t < duration) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
