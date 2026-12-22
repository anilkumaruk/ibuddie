import { useEffect, useRef } from "react";
import { reducedMotion } from "./fx.jsx";

// 3D helpers for the whole app (styles in src/motion.css, "3D" sections). Nothing here moves
// the layout: cards only turn in place, and everything stays still with "Reduce motion".
//
// initDepth() runs once (main.jsx) and makes the whole app 3D:
//  - every button, tab, menu item, card (kit <Card>) and .ib-tilt card turns toward the mouse
//    and lifts off the page; pressing it (mouse or finger) dips it toward the spot you press;
//  - .ib-tilt cards also get a moving glare, floating .ib-z1 / .ib-z2 parts, and lean a little
//    as the phone itself is tilted (gyroscope);
//  - Back navigation is marked, so pages swing in from the other side.
// Skipped: disabled buttons, inline text links, anything inside the login, and any element that
// holds an open popup (turning it would move the popup).

const MAX_DEG = 14; // bold: big turns on small cards
const PHONE_DEG = 7; // gentle lean from moving the phone

const PRESSABLE = '.ib-tilt, .ib-card3d, button, [role="button"], [role="tab"], a[href]';

// The element under the pointer that should turn, or null.
const FIELDS = 'input, textarea, select, [contenteditable="true"]';
function target(node) {
  if (node?.closest?.(FIELDS)) return null; // typing never moves anything
  const el = node?.closest?.(PRESSABLE);
  if (!el || !el.closest(".ibuddie-root")) return null;
  if (el.disabled || el.getAttribute("aria-disabled") === "true" || el.closest(".ib-no3d")) return null;
  if (el.tagName === "A" && getComputedStyle(el).display === "inline") return null;
  if (el.querySelector('[style*="position: fixed"]')) return null;
  // Cards that hold a form stay put, so the boxes don't move while someone types.
  if (!el.matches('button, [role="button"], [role="tab"], a[href]') && el.querySelector(FIELDS)) return null;
  if (el.offsetWidth > 1100 || el.offsetHeight > 700) return null; // page-sized wrappers
  return el;
}

function maxFor(el) {
  const w = el.offsetWidth || 1, h = el.offsetHeight || 1;
  // Wide or tall things turn less, or their far edge swings too far; small buttons wobble more.
  const big = Math.max(w, h * 1.6);
  if (!el.classList.contains("ib-tilt") && big < 90) return 22;
  return big > 520 ? MAX_DEG * 0.35 : big > 340 ? MAX_DEG * 0.6 : MAX_DEG;
}

function aim(el, x, y) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const px = Math.min(1, Math.max(0, (x - r.left) / r.width));
  const py = Math.min(1, Math.max(0, (y - r.top) / r.height));
  const m = maxFor(el);
  el.style.setProperty("--rx", `${((0.5 - py) * m).toFixed(2)}deg`);
  el.style.setProperty("--ry", `${((px - 0.5) * m).toFixed(2)}deg`);
  el.style.setProperty("--px", (px * 2 - 1).toFixed(3));
  el.style.setProperty("--py", (py * 2 - 1).toFixed(3));
  el.style.setProperty("--gx", `${(px * 100).toFixed(1)}%`);
  el.style.setProperty("--gy", `${(py * 100).toFixed(1)}%`);
  el.classList.add("ib-tilting");
}

function settle(el) {
  if (!el) return;
  for (const p of ["--rx", "--ry", "--px", "--py", "--gx", "--gy"]) el.style.removeProperty(p);
  el.classList.remove("ib-tilting", "ib-pressing");
}

let started = false;
export function initDepth() {
  if (started || typeof window === "undefined") return;
  started = true;

  if (reducedMotion()) return;

  // ---- Mouse and pen: follow the pointer (one update per frame) ----
  let active = null;
  let pending = null;
  let raf = 0;
  const flush = () => {
    raf = 0;
    if (!pending) return;
    const { el, x, y } = pending;
    pending = null;
    if (el !== active) { settle(active); active = el; }
    if (el) aim(el, x, y);
  };
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    pending = { el: target(e.target), x: e.clientX, y: e.clientY };
    if (!raf) raf = requestAnimationFrame(flush);
  }, { passive: true });
  document.addEventListener("pointerleave", () => { settle(active); active = null; });
  window.addEventListener("blur", () => { settle(active); active = null; });

  // ---- Press (finger or mouse button): the thing dips toward the spot you press ----
  let touched = null;
  const release = () => {
    const el = touched;
    touched = null;
    if (!el) return;
    el.classList.remove("ib-pressing");
    if (el !== active) setTimeout(() => settle(el), 140);
  };
  document.addEventListener("pointerdown", (e) => {
    const el = target(e.target);
    if (!el) return;
    touched = el;
    aim(el, e.clientX, e.clientY);
    el.classList.add("ib-pressing");
  }, { passive: true });
  document.addEventListener("pointerup", release, { passive: true });
  document.addEventListener("pointercancel", release, { passive: true });

  // ---- Phones: cards lean as the phone is tilted ----
  // The rest position follows the way the phone is held, so only movement counts.
  if (window.matchMedia?.("(pointer: coarse)").matches && "DeviceOrientationEvent" in window) {
    let base = null;
    let last = 0;
    let lx = 0, ly = 0;
    window.addEventListener("deviceorientation", (e) => {
      if (e.beta == null || e.gamma == null || document.hidden) return;
      const now = performance.now();
      if (now - last < 50) return; // ~20 updates a second is plenty
      last = now;
      if (!base) base = { b: e.beta, g: e.gamma };
      base.b += (e.beta - base.b) * 0.02;
      base.g += (e.gamma - base.g) * 0.02;
      const clamp = (v) => Math.max(-1, Math.min(1, v));
      const x = clamp((e.gamma - base.g) / 20) * PHONE_DEG;
      const y = clamp((e.beta - base.b) / 20) * -PHONE_DEG;
      if (Math.abs(x - lx) < 0.15 && Math.abs(y - ly) < 0.15) return;
      lx = x; ly = y;
      // Only the cards on screen are touched, not the whole page.
      for (const el of document.querySelectorAll(".ib-tilt")) {
        el.style.setProperty("--dry", `${x.toFixed(2)}deg`);
        el.style.setProperty("--drx", `${y.toFixed(2)}deg`);
      }
    }, { passive: true });
  }
}

// Wraps a number that flips over in 3D each time it changes (XP, streak).
export function Pop3D({ value, children }) {
  const ref = useRef(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = ref.current;
    if (!el || reducedMotion()) return;
    el.classList.remove("ib-flip-num");
    void el.offsetWidth; // restart the animation
    el.classList.add("ib-flip-num");
  }, [value]);
  return <span ref={ref} style={{ display: "inline-block" }}>{children}</span>;
}
