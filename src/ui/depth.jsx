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

  // Pages swing in from the left after Back, from the right otherwise.
  window.addEventListener("popstate", () => {
    if (!document.documentElement.dataset.ibCube) markEntering("back");
  });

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

// For a moment after a navigation, the page that mounts in .ib-views gets a class saying how it
// should come in ("back", "next", "prev"). The class stays on that page, so its animation runs
// once and never replays (switching a page-wide attribute would restart every page's animation).
function markEntering(kind) {
  const views = document.querySelector(".ib-views");
  if (!views) return;
  const mo = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeType !== 1 || n.tagName === "STYLE" || n.classList.contains("ib-bg3d") || n.classList.contains("ib-topbar")) continue;
      if ((n.getAttribute("style") || "").includes("position: fixed")) continue; // popups keep their own entrance
      n.classList.add(`ib-enter-${kind}`);
    }
  });
  mo.observe(views, { childList: true });
  setTimeout(() => mo.disconnect(), 700);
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

// Cube page turn between tabs (Ask → Practice → …): the page you leave rotates away like the
// side of a cube while the new one rotates in after it. dir: "next" (a tab to the right) or
// "prev". The old page is a frozen copy (it can't be tapped) that is removed after the turn.
export function cubeTurn(dir) {
  if (typeof document === "undefined" || reducedMotion()) return;
  const views = document.querySelector(".ib-views");
  if (!views) return;
  const box = views.getBoundingClientRect();
  // Skip the 3D background and the top bar (it stays); copy the page itself.
  const pages = [...views.children].filter((el) => !el.classList.contains("ib-bg3d") && !el.classList.contains("ib-topbar") &&
    el.tagName !== "STYLE" && !(el.getAttribute("style") || "").includes("position: fixed"));
  if (!pages.length) return;

  const frame = document.createElement("div");
  frame.className = "ib-cube-ghost";
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, {
    position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`,
    overflow: "hidden", pointerEvents: "none", zIndex: "30", perspective: "1300px",
  });
  const face = document.createElement("div");
  Object.assign(face.style, { position: "absolute", inset: "0", transformOrigin: dir === "next" ? "100% 50%" : "0% 50%", backfaceVisibility: "hidden" });
  for (const page of pages) {
    const r = page.getBoundingClientRect();
    const copy = page.cloneNode(true);
    // Keep where each scrolled list was, so the copy looks exactly like the page.
    const from = [page, ...page.querySelectorAll("*")];
    const to = [copy, ...copy.querySelectorAll("*")];
    from.forEach((el, i) => { if (el.scrollTop && to[i]) to[i].dataset.ibScroll = el.scrollTop; });
    copy.querySelectorAll('[style*="position: fixed"], video, audio, iframe').forEach((el) => el.remove()); // no sound or popups in the copy
    Object.assign(copy.style, { position: "absolute", left: `${r.left - box.left}px`, top: `${r.top - box.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0" });
    face.appendChild(copy);
  }
  frame.appendChild(face);
  document.body.appendChild(frame);
  frame.querySelectorAll("[data-ib-scroll]").forEach((el) => { el.scrollTop = Number(el.dataset.ibScroll); });

  const out = dir === "next"
    ? [{ transform: "translateX(0) rotateY(0)", opacity: 1 }, { transform: "translateX(-100%) rotateY(-90deg)", opacity: 0.2 }]
    : [{ transform: "translateX(0) rotateY(0)", opacity: 1 }, { transform: "translateX(100%) rotateY(90deg)", opacity: 0.2 }];
  const anim = face.animate(out, { duration: 650, easing: "cubic-bezier(0.45, 0, 0.25, 1)", fill: "forwards" });
  anim.onfinish = () => frame.remove();
  setTimeout(() => frame.remove(), 1200); // in case the animation is interrupted

  // The new page rotates in from the other side (CSS: .ib-enter-next / .ib-enter-prev).
  markEntering(dir);
  const root = document.documentElement;
  root.dataset.ibCube = dir;
  clearTimeout(cubeTurn.timer);
  cubeTurn.timer = setTimeout(() => { delete root.dataset.ibCube; }, 800);
}
