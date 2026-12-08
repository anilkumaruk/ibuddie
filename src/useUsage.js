import { useCallback, useEffect, useState } from "react";
import { authHeaders } from "./apiAuth.js";

// The student's AI allowance, as the server counts it (GET /api/usage). Display only — the
// server enforces every limit and answers 429 LIMIT_REACHED when one is used up.
//
// usage = { guest, plan, features: { fastDoubt: { used, limit, remaining, period, resetsAt }, … },
//           charges: { mockTestLive: "fastDoubt" | "mockTestLive", studyPlan: … } } | null

// Student-facing modes (AI_COST_PLAN_SPEC.md §1A). Never show model or provider names.
export const MODES = {
  spark: { id: "spark", label: "iBuddie Spark", short: "Spark", feature: "fastDoubt" },
  mind: { id: "mind", label: "iBuddie Mind", short: "Mind", feature: "deepDoubt" },
  lite: { id: "lite", label: "iBuddie Lite", short: "Lite", feature: null },
};
export const SELECTABLE_MODES = ["spark", "mind", "lite"];

export const PERIOD_WORD = { day: "today", month: "this month", total: "" };

export function useUsage(signedIn, uid) {
  const [usage, setUsage] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const headers = await authHeaders();
      if (!headers.Authorization) return;
      const res = await fetch("/api/usage", { headers });
      if (res.ok) setUsage(await res.json());
    } catch (e) {
      console.error("Couldn't load usage:", e);
    }
  }, []);

  useEffect(() => {
    if (signedIn) refresh();
    else setUsage(null);
  }, [signedIn, uid, refresh]);

  // Count one use locally so meters move at once; the next refresh() corrects it.
  const spend = useCallback((feature) => {
    if (!feature) return;
    setUsage((u) => {
      const m = u?.features?.[feature];
      if (!m) return u;
      return { ...u, features: { ...u.features, [feature]: { ...m, used: m.used + 1, remaining: Math.max(0, m.remaining - 1) } } };
    });
  }, []);

  return { usage, refresh, spend };
}

// The server's refusal for an AI request, read from a non-OK response:
// { kind: "limit", body } | { kind: "rate" } | { kind: "guest" } | { kind: "message", message } | null.
export async function readRefusal(res) {
  if (res.ok) return null;
  const body = await res.clone().json().catch(() => ({}));
  if (res.status === 429 && body.code === "LIMIT_REACHED") return { kind: "limit", body };
  if (res.status === 429 && body.code === "RATE_LIMITED") return { kind: "rate" };
  if (res.status === 403 && body.error === "guest_limit_reached") return { kind: "guest" };
  if (res.status === 413 && body.message) return { kind: "message", message: body.message };
  return null;
}

export const RATE_MESSAGE = "One question every few seconds, please — try again in a moment.";

// Photos are sent at most 1024 px on the long side (spec §2 abuse protection) as JPEG.
export function shrinkImage(file, max = 1024) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Couldn't read that image."));
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF"; // transparent PNGs become white, not black, as JPEG
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve({ mediaType: "image/jpeg", data: dataUrl.split(",")[1], previewUrl: dataUrl });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
