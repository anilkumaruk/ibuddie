import { useEffect, useRef } from "react";
import { reducedMotion } from "./fx.jsx";

// A glowing 3D atom: a gold core, three tilted orbits with electrons and a halo of sparkles.
// Real 3D maths (rotation + perspective) drawn on one small canvas, so it needs no 3D library
// and stays light on cheap phones. It turns by itself; drag it to spin it, tap to give it a
// whirl. It pauses when it's off screen or the app is in the background, and stands still for
// anyone with "Reduce motion" on. `dark` is for dark cards (glowing colours); otherwise the
// colours are deeper so it reads on the light paper background.

const TAU = Math.PI * 2;

function rotX(p, a) { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; }
function rotY(p, a) { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], -p[0] * s + p[2] * c]; }
function rotZ(p, a) { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]; }

const ORBITS = [
  { tilt: 1.2, turn: 0, speed: 1.3, phase: 0, colour: [245, 184, 0] },
  { tilt: 1.2, turn: TAU / 3, speed: -1.05, phase: 2.1, colour: [226, 76, 120] },
  { tilt: 1.2, turn: (2 * TAU) / 3, speed: 0.9, phase: 4.2, colour: [96, 165, 250] },
];
const DEEP = [[184, 134, 11], [142, 21, 55], [44, 92, 143]];

export default function Atom3D({ size = 120, dark = false, style, className }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const C = size / 2;
    const R = size * 0.36; // orbit radius
    const F = size * 2.4; // camera distance (perspective)
    const core = size * 0.11;
    const sparkles = Array.from({ length: 16 }, (_, i) => {
      const u = Math.acos(1 - (2 * (i + 0.5)) / 16), v = i * 2.399963; // even spread on a sphere
      return { p: [Math.sin(u) * Math.cos(v) * R * 1.3, Math.cos(u) * R * 1.3, Math.sin(u) * Math.sin(v) * R * 1.3], tw: Math.random() * TAU };
    });
    const trails = ORBITS.map(() => []);

    let yaw = 0.4, pitch = -0.35, vYaw = 0.55, boost = 0;
    let drag = null;
    let running = false, visible = true, raf = 0, last = 0, t = 0;
    const still = reducedMotion();

    const project = (p) => {
      const q = rotX(rotY(p, yaw), pitch);
      const k = F / (F - q[2]);
      return { x: C + q[0] * k, y: C + q[1] * k, z: q[2], k };
    };
    const orbitPoint = (o, a) => rotZ(rotX([Math.cos(a) * R, Math.sin(a) * R, 0], o.tilt), o.turn);
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

    function glowBall(x, y, r, c, a = 1) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
      g.addColorStop(0, rgba([255, 255, 255], a));
      g.addColorStop(0.25, rgba(c, a));
      g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 3, 0, TAU); ctx.fill();
    }

    function drawOrbit(o, i, front) {
      const col = dark ? o.colour : DEEP[i];
      const N = 72;
      ctx.lineCap = "round";
      for (let s = 0; s < N; s++) {
        const a = projectAt(o, (s / N) * TAU), b = projectAt(o, ((s + 1) / N) * TAU);
        const z = (a.z + b.z) / 2;
        if (front !== z >= 0) continue;
        const depth = (z + R) / (2 * R); // 0 far .. 1 near
        ctx.strokeStyle = rgba(col, (dark ? 0.18 : 0.22) + depth * (dark ? 0.6 : 0.55));
        ctx.lineWidth = (dark ? 1.1 : 1.3) + depth * 1.4;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    function projectAt(o, a) { return project(orbitPoint(o, a)); }

    function drawElectron(o, i, front) {
      const col = dark ? o.colour : DEEP[i];
      const a = o.phase + t * o.speed * (1 + boost);
      const e = project(orbitPoint(o, a));
      if (front !== e.z >= 0) return;
      // Fading tail behind the electron.
      const tail = trails[i];
      for (let j = 0; j < tail.length; j++) {
        const p = tail[j];
        ctx.fillStyle = rgba(col, (j / tail.length) * 0.35);
        ctx.beginPath(); ctx.arc(p.x, p.y, size * 0.012 * p.k * (j / tail.length + 0.3), 0, TAU); ctx.fill();
      }
      glowBall(e.x, e.y, size * 0.028 * e.k, col, 0.95);
    }

    function drawCore() {
      const pulse = 1 + Math.sin(t * 2.4) * 0.05;
      const r = core * pulse;
      // Halo
      const h = ctx.createRadialGradient(C, C, r * 0.5, C, C, r * 3.2);
      h.addColorStop(0, dark ? "rgba(245,184,0,0.45)" : "rgba(184,134,11,0.28)");
      h.addColorStop(1, "rgba(245,184,0,0)");
      ctx.fillStyle = h;
      ctx.beginPath(); ctx.arc(C, C, r * 3.2, 0, TAU); ctx.fill();
      // Lit sphere: bright top-left, deep maroon rim.
      const g = ctx.createRadialGradient(C - r * 0.4, C - r * 0.45, r * 0.1, C, C, r);
      g.addColorStop(0, "#FFF7DC");
      g.addColorStop(0.35, "#F5B800");
      g.addColorStop(0.8, "#C0610B");
      g.addColorStop(1, "#7A1230");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(C, C, r, 0, TAU); ctx.fill();
    }

    function drawSparkles(front) {
      for (const s of sparkles) {
        const p = project(s.p);
        if (front !== p.z >= 0) continue;
        const tw = 0.5 + 0.5 * Math.sin(t * 2 + s.tw);
        const depth = (p.z + R * 1.3) / (2.6 * R);
        ctx.fillStyle = dark ? `rgba(255,236,170,${0.15 + tw * 0.7 * depth})` : `rgba(184,134,11,${0.1 + tw * 0.5 * depth})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, (0.6 + tw * 1.1) * p.k, 0, TAU); ctx.fill();
      }
    }

    function draw() {
      ctx.clearRect(0, 0, size, size);
      // Back half, then the core, then the front half: real depth order.
      drawSparkles(false);
      ORBITS.forEach((o, i) => drawOrbit(o, i, false));
      ORBITS.forEach((o, i) => drawElectron(o, i, false));
      drawCore();
      ORBITS.forEach((o, i) => drawOrbit(o, i, true));
      ORBITS.forEach((o, i) => drawElectron(o, i, true));
      drawSparkles(true);
    }

    function frame(now) {
      raf = 0;
      if (!running) return;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      t += dt;
      boost *= 0.96;
      if (!drag) {
        vYaw += (0.55 - vYaw) * 0.02; // ease back to the slow turn
        yaw += vYaw * dt;
        pitch += (-0.35 + Math.sin(t * 0.6) * 0.18 - pitch) * 0.03;
      }
      ORBITS.forEach((o, i) => {
        const e = project(orbitPoint(o, o.phase + t * o.speed * (1 + boost)));
        trails[i].push(e);
        if (trails[i].length > 10) trails[i].shift();
      });
      draw();
      raf = requestAnimationFrame(frame);
    }
    const start = () => {
      if (still || running || !visible || document.hidden) return;
      running = true; last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => { running = false; cancelAnimationFrame(raf); raf = 0; };

    if (still) { t = 1.2; draw(); return undefined; }

    // Drag to spin (mouse, or a sideways swipe on phones); tap for a whirl.
    const down = (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0, time: performance.now() }; };
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
      yaw += dx * 0.012; pitch = Math.max(-1.2, Math.min(1.2, pitch + dy * 0.008));
      vYaw = dx * 0.6;
    };
    const up = () => {
      if (drag && drag.moved < 6) { vYaw = 7; boost = 2.5; } // a tap: whirl
      drag = null;
    };
    canvas.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);

    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) start(); else stop(); });
    io.observe(canvas);
    const onVis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVis);
    draw();
    start();

    return () => {
      stop();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [size, dark]);

  return (
    <canvas
      ref={ref}
      className={className}
      aria-hidden="true"
      title="Drag to spin"
      style={{ width: size, height: size, display: "block", touchAction: "pan-y", cursor: "grab", ...style }}
    />
  );
}
