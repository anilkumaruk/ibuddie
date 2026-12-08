// iBuddie Genius, Elite's personal learning assistant (AI_COST_PLAN_SPEC.md §4 "Elite AI
// assistant"): one check-in a day — a short plan for today built from the student's own recent
// progress, which the app sends as `context` (their mock scores, weak and due topics, streak).
// POST { context } → { text }. Counts 1 "assistant" (Elite: 30 a month) only on success.
import { callModel } from "../lib/ai/callModel.js";
import { gate, json, busy } from "../lib/ai/gate.js";

export const config = { runtime: "edge" };

const MAX_CONTEXT = 4000;

const SYSTEM = `You are iBuddie Genius, a personal learning coach inside iBuddie, an exam-prep app for Karnataka PUC students (NEET, JEE, KCET, PUC boards).
Each day the student opens a check-in. You get a summary of their recent progress. Reply with today's plan:
- One warm, specific opening line that notices something real in their progress (an improvement, a streak, a slip).
- Then exactly three numbered tasks for today, most important first. Each names a concrete topic or action from their data and a time in minutes (15–45). Prefer weak topics, topics due for revision, and the subject they've neglected.
- End with one short line of encouragement.
Under 130 words. Plain text, no markdown other than the "1." "2." "3." numbering. If there's little data, give a sensible starter plan for their exam and say a mock test will help you personalise it.
Never mention which AI, model or company powers you.`;

export default async function handler(req, context) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const body = await req.json().catch(() => ({}));
  const ctx = typeof body.context === "string" ? body.context.trim() : "";
  if (!ctx) return json({ error: "bad_request" }, 400);
  if (ctx.length > MAX_CONTEXT) return json({ error: "too_long" }, 413);

  const g = await gate(req, "assistant", context);
  if (g.response) return g.response;

  const result = await callModel("assistant", {
    system: SYSTEM,
    messages: [{ role: "user", content: ctx }],
    onUsage: g.logUsage,
  });
  if (!result.ok) return busy(result.status);
  const text = result.text.trim();
  if (!text) return busy(502);
  await g.commit();
  return json({ text });
}
