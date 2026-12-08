// Live mock test (no bank questions available, or the student asked for a fresh one).
// POST { subject, exam, count, chapter?, puc? } → { questions }.
//
// Written at the real exam's level (lib/examPatterns.js) in parallel batches of 5 (lib/mockWriter.js),
// each on its own slice of the syllabus, so a 15-question test comes back as fast as a 5-question
// one and doesn't repeat itself. Non-streaming: the quiz needs complete, valid JSON.
// Counted once, only when enough questions came back.
import { callModel } from "../lib/ai/callModel.js";
import { gate, busy, json, reportToServer } from "../lib/ai/gate.js";
import { cleanQuestion, parseJsonArray, findChapter, EXAM_SUBJECTS, SUBJECT_CODES } from "../lib/bank.js";
import { mockSystem, planBatches, batchPrompt, looksUnsure } from "../lib/mockWriter.js";

export const config = { runtime: "edge" };

const DEADLINE_MS = 24000;
const SUBJECTS = Object.keys(SUBJECT_CODES);

export default async function handler(req, context) {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const body = await req.json().catch(() => ({}));
  const exam = EXAM_SUBJECTS[body.exam] ? body.exam : "NEET";
  const subject = String(body.subject || "");
  if (!SUBJECTS.includes(subject)) return json({ error: "bad_request", message: "Pick a subject for the test." }, 400);
  // `chapter` is a syllabus chapter (Chapter Tests, chapter mocks) or, from the revision
  // recall check, a topic name: anything not in the syllabus is treated as a topic to focus on.
  const asked = String(body.chapter || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const chapter = asked ? findChapter(subject, asked, body.puc === "1st" || body.puc === "2nd" ? body.puc : undefined) : null;
  const topic = asked && !chapter ? asked : null;

  // Signed-in (or guest) students only; refuses over-limit or too-fast requests before any
  // AI tokens are spent.
  const g = await gate(req, "mockTestLive", context);
  if (g.response) return g.response;

  const batches = planBatches({ subject, chapter: chapter?.chapter, puc: chapter?.puc, topic, count: parseInt(body.count, 10) || 10 });
  const want = batches.reduce((n, b) => n + b.count, 0);
  const system = mockSystem(exam, subject);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEADLINE_MS);

  let results;
  try {
    results = await Promise.all(batches.map(async (batch) => {
      try {
        const r = await callModel("mockTest", { system, messages: [{ role: "user", content: batchPrompt(batch) }], signal: controller.signal, onUsage: g.logUsage });
        if (!r.ok) return { status: r.status, questions: [] };
        return { questions: parseJsonArray(r.text).map(cleanQuestion).filter((q) => q && !looksUnsure(q)).slice(0, batch.count) };
      } catch (e) {
        return { status: e?.name === "AbortError" ? 504 : 502, questions: [] };
      }
    }));
  } finally {
    clearTimeout(timer);
  }

  const questions = results.flatMap((r) => r.questions);
  // A batch or two can fail; the test still goes ahead if most of it came back.
  if (questions.length < Math.max(3, Math.ceil(want / 2))) {
    console.error("[mock-test] too few questions:", questions.length, "of", want, results.map((r) => r.status || "ok"));
    if (results.some((r) => r.status === 504)) return json({ error: "timeout", message: "That took too long to write. Please try again." }, 504);
    return busy(results.find((r) => r.status)?.status || 502);
  }

  await g.commit();
  // Into the bank as "unchecked": students get them only once they're checked (admin Content
  // bank page, or the content script's cross-check).
  reportToServer(req, "bank", { action: "save", exam, subject, chapter: chapter?.chapter || null, questions }, context);
  return json({ questions });
}
