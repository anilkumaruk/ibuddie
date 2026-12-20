import { useEffect, useRef } from "react";
import { reducedMotion } from "./fx.jsx";

// The live 3D world behind every page: wire cubes, crystals, rings, little atoms, glowing orbs
// and study symbols (π, ∫, E=mc², H₂O…) drifting and turning in real 3D depth. Far things are
// small and faint, near things big and clear. The whole scene shifts with the mouse, with the
// phone's tilt and as pages scroll (near things move more than far ones), so it always feels
// deep. One canvas, no library; ~30 frames a second, paused when the app is in the background,
// a single still frame with "Reduce motion". Kept faint on purpose so text stays easy to read.

const TAU = Math.PI * 2;
const F = 800; // camera distance
const NEAR = 260, FAR = -700;

const LIGHT = [[184, 134, 11], [142, 21, 55], [44, 92, 143], [47, 107, 74], [110, 74, 142]];
const DARK = [[245, 184, 0], [236, 96, 140], [96, 165, 250], [94, 200, 140], [180, 140, 230]];
const GLYPHS = ["π", "∑", "∫", "Δ", "√x", "λ", "E=mc²", "H₂O", "∞", "θ", "F=ma", "sin θ", "dy/dx", "pH", "ATP", "Ω"];

const SHAPES = {
  cube: {
    v: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    e: [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]],
  },
  octa: {
    v: [[1.3, 0, 0], [-1.3, 0, 0], [0, 1.3, 0], [0, -1.3, 0], [0, 0, 1.3], [0, 0, -1.3]],
    e: [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 4], [4, 3], [3, 5], [5, 2]],
  },
  tetra: {
    v: [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]],
    e: [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]],
  },
};
const KINDS = ["cube", "octa", "tetra", "ring", "atom", "glyph", "glyph", "orb", "cube", "glyph"];

function rot(p, ax, ay, az) {
  let [x, y, z] = p;
  let c = Math.cos(ax), s = Math.sin(ax);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(ay); s = Math.sin(ay);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(az); s = Math.sin(az);
  [x, y] = [x * c - y * s, x * s + y * c];
  return [x, y, z];
}

function makeThing(w, h, i, anywhere) {
  const kind = KINDS[i % KINDS.length];
  return {
    kind,
    x: (Math.random() - 0.5) * w * 1.3,
    y: anywhere ? (Math.random() - 0.5) * h * 1.3 : h * 0.75 + Math.random() * 80,
    z: FAR + Math.random() * (NEAR - FAR),
    size: kind === "orb" ? 26 + Math.random() * 30 : kind === "glyph" ? 15 + Math.random() * 13 : 14 + Math.random() * 16,
    ax: Math.random() * TAU, ay: Math.random() * TAU, az: Math.random() * TAU,
    vax: (Math.random() - 0.5) * 0.7, vay: (Math.random() - 0.5) * 0.9, vaz: (Math.random() - 0.5) * 0.4,
    vy: -(6 + Math.random() * 12), vx: (Math.random() - 0.5) * 6,
    colour: Math.floor(Math.random() * LIGHT.length),
    glyph: GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
    phase: Math.random() * TAU,
  };
}

export default function Scene3D({ dark = false, className, style }) {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    let W = 0, H = 0;
    let things = [];

    const fit = () => {
      W = host.clientWidth; H = host.clientHeight;
      if (!W || !H) return;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const want = Math.max(10, Math.min(30, Math.round((W * H) / 30000)));
      while (things.length < want) things.push(makeThing(W, H, things.length, true));
      things.length = want;
    };
    fit();

    // Camera: follows the mouse / phone tilt, and the page scroll, smoothly.
    const cam = { x: 0, y: 0, tx: 0, ty: 0, sy: 0, tsy: 0 };
    const onMove = (e) => {
      if (e.pointerType === "touch") return;
      cam.tx = (e.clientX / window.innerWidth - 0.5) * 90;
      cam.ty = (e.clientY / window.innerHeight - 0.5) * 70;
    };
    let base = null;
    const onTilt = (e) => {
      if (e.beta == null || e.gamma == null) return;
      if (!base) base = { b: e.beta, g: e.gamma };
      base.b += (e.beta - base.b) * 0.02; base.g += (e.gamma - base.g) * 0.02;
      cam.tx = Math.max(-1, Math.min(1, (e.gamma - base.g) / 20)) * 90;
      cam.ty = Math.max(-1, Math.min(1, (e.beta - base.b) / 20)) * 70;
    };
    const onScroll = (e) => {
      const t = e.target;
      if (t && t.scrollTop != null && host.contains(t)) cam.tsy = t.scrollTop * 0.35;
    };

    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

    function draw() {
      ctx.clearRect(0, 0, W, H);
      const pal = dark ? DARK : LIGHT;
      const strength = dark ? 0.7 : 0.5; // faint, so words stay easy to read
      // Far first, near last.
      const order = [...things].sort((a, b) => a.z - b.z);
      for (const o of order) {
        const k = F / (F - o.z);
        const depth = (o.z - FAR) / (NEAR - FAR); // 0 far .. 1 near
        const px = W / 2 + (o.x - cam.x * depth * 1.4) * k;
        const py = H / 2 + (o.y - (cam.y + cam.sy) * (0.3 + depth)) * k;
        if (px < -120 || px > W + 120 || py < -120 || py > H + 120) continue;
        const a = strength * (0.25 + depth * 0.75);
        const col = pal[o.colour];
        const s = o.size * k;
        ctx.lineWidth = Math.max(0.6, 1.3 * k);
        ctx.lineJoin = "round";

        if (o.kind === "orb") {
          const g = ctx.createRadialGradient(px - s * 0.3, py - s * 0.3, 0, px, py, s);
          g.addColorStop(0, rgba(dark ? [255, 255, 255] : col, a * 0.9));
          g.addColorStop(0.35, rgba(col, a * 0.55));
          g.addColorStop(1, rgba(col, 0));
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(px, py, s, 0, TAU); ctx.fill();
        } else if (o.kind === "glyph") {
          // Text spinning in 3D: squeezed as it turns edge-on.
          const turn = Math.cos(o.ay);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(Math.sin(o.az) * 0.4);
          ctx.scale(Math.abs(turn) < 0.08 ? 0.08 : turn, 1);
          ctx.font = `600 ${Math.round(s * 1.1)}px 'Inter Display', Inter, system-ui, sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillStyle = rgba(col, a * (turn > 0 ? 1 : 0.55));
          ctx.fillText(o.glyph, 0, 0);
          ctx.restore();
        } else if (o.kind === "ring" || o.kind === "atom") {
          const rings = o.kind === "atom" ? [0, TAU / 3, (2 * TAU) / 3] : [0];
          for (const extra of rings) {
            ctx.strokeStyle = rgba(col, a);
            ctx.beginPath();
            for (let i = 0; i <= 28; i++) {
              const t = (i / 28) * TAU;
              const p = rot([Math.cos(t) * 1.3, Math.sin(t) * 1.3 * (o.kind === "atom" ? 0.38 : 1), 0], o.ax, o.ay, o.az + extra);
              const q = F / (F - (o.z + p[2] * o.size));
              const x = px + p[0] * o.size * q, y = py + p[1] * o.size * q;
              if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            }
            ctx.stroke();
          }
          if (o.kind === "atom") {
            ctx.fillStyle = rgba(col, Math.min(1, a * 1.6));
            ctx.beginPath(); ctx.arc(px, py, Math.max(1.5, s * 0.18), 0, TAU); ctx.fill();
          }
        } else {
          const shape = SHAPES[o.kind];
          const pts = shape.v.map((v) => {
            const p = rot(v, o.ax, o.ay, o.az);
            const q = F / (F - (o.z + p[2] * o.size));
            return [px + p[0] * o.size * q, py + p[1] * o.size * q, p[2]];
          });
          for (const [i, j] of shape.e) {
            const zf = (pts[i][2] + pts[j][2]) / 2; // back edges fainter: real depth inside the shape
            ctx.strokeStyle = rgba(col, a * (0.45 + 0.55 * ((zf + 1.3) / 2.6)));
            ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[j][0], pts[j][1]); ctx.stroke();
          }
        }
      }
    }

    function step(dt) {
      cam.x += (cam.tx - cam.x) * 0.05;
      cam.y += (cam.ty - cam.y) * 0.05;
      cam.sy += (cam.tsy - cam.sy) * 0.08;
      for (let i = 0; i < things.length; i++) {
        const o = things[i];
        o.ax += o.vax * dt; o.ay += o.vay * dt; o.az += o.vaz * dt;
        o.y += o.vy * dt; o.x += o.vx * dt;
        o.z += Math.sin((o.phase += dt * 0.3)) * 6 * dt;
        if (o.y < -H * 0.8 - 100) things[i] = makeThing(W, H, i, false); // drifted off the top: a new one rises from below
      }
    }

    const still = reducedMotion();
    if (still) { draw(); return undefined; }

    let raf = 0, last = 0, running = false;
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return; // ~30 fps is plenty for a slow drift
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      step(dt);
      draw();
    };
    const start = () => { if (running || document.hidden) return; running = true; last = 0; raf = requestAnimationFrame(frame); };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    const onVis = () => (document.hidden ? stop() : start());

    const ro = new ResizeObserver(() => { fit(); draw(); });
    ro.observe(host);
    window.addEventListener("pointermove", onMove, { passive: true });
    if (window.matchMedia?.("(pointer: coarse)").matches) window.addEventListener("deviceorientation", onTilt, { passive: true });
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("visibilitychange", onVis);
    start();

    return () => {
      stop();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("deviceorientation", onTilt);
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [dark]);

  return (
    <canvas
      ref={ref}
      className={className}
      aria-hidden="true"
      style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", zIndex: -1, pointerEvents: "none", ...style }}
    />
  );
}
