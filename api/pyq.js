import { callModel } from "../lib/ai/callModel.js";
import { gate, busy, reportToServer } from "../lib/ai/gate.js";
import { UNMETERED } from "../lib/usage.js";
import { realQuestion } from "../lib/pyqQuestionStore.js";
import { answerText } from "../lib/pyqQuestions.js";

export const config = { runtime: "edge" };

// If strict JSON.parse fails (e.g. the model's response got truncated mid-array, or
// included one malformed entry), salvage whatever complete {...} objects we can find
// instead of throwing away the whole batch over one bad question.
function repairAndParseQuestions(rawText) {
  const objectMatches = rawText.match(/\{[^{}]*\}/g) || [];
  const recovered = [];
  for (const chunk of objectMatches) {
    try {
      const obj = JSON.parse(chunk);
      if (obj && typeof obj.question === "string" && Array.isArray(obj.options)) {
        recovered.push(obj);
      }
    } catch {
      // skip this one malformed object, keep going
    }
  }
  return recovered;
}

export default async function handler(req, context) {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405 });
  }

  // Signed-in (or guest) students only; refuses over-limit or too-fast requests before any
  // AI tokens are spent. Counted below only once generation succeeded.
  const g = await gate(req, UNMETERED, context);
  if (g.response) return g.response;

  const { subject, exam, puc, chapter, year, basedOn } = await req.json();
  // "Twins": one new question for each real past-paper question named here (looked up on the
  // server, so the prompt only ever holds our stored papers).
  const based = (await Promise.all((Array.isArray(basedOn) ? basedOn : [])
    .slice(0, 4)
    .map(async (b) => {
      const paper = String(b?.paper || ""), index = Number(b?.index);
      const q = await realQuestion(paper, index).catch(() => null);
      return q && { paper, index, q };
    }))).filter(Boolean);
  const pucLabel = puc === "1st" ? "1st PUC (Class 11 equivalent, Karnataka)" : "2nd PUC (Class 12 equivalent, Karnataka)";

  const scopeLine = chapter
    ? `Every question must come specifically from the chapter "${chapter}" — do not include questions from any other chapter.`
    : year
    ? `Write these in the style, difficulty, and question patterns typical of the ${year} ${exam} exam specifically — these are practice questions YOU are generating in that ${year} style, not claimed to be verbatim reproductions of the real ${year} paper.`
    : `Cover a spread of different topics within ${subject}.`;

  const twinPrompt = based.length && `You are an exam-prep content mentor for iBuddie, an exam-prep app for Indian students.
Below are ${based.length} real questions from past ${exam} papers on the ${subject} chapter "${chapter || "this chapter"}".
For EACH real question, write ONE new multiple-choice question that tests the same concept at the same difficulty, in the same exam style, but with different numbers, a different situation or different wording. Never copy the real question or its options. The new question must be fully solvable from its own text (no figures).
Real questions:
${based.map((b, i) => `${i + 1}. ${b.q.question}\n${b.q.options?.length ? `Options: ${b.q.options.join(" | ")}` : "(No options: the answer is a number.)"}${answerText(b.q) ? `\nOfficial answer: ${answerText(b.q)}` : ""}`).join("\n\n")}

Respond with ONLY a raw JSON array of exactly ${based.length} items, in the same order as the real questions — no markdown code fences, no commentary. Each item must have exactly this shape:
{"topic": "short topic name", "difficulty": "Easy, Medium, or Hard", "question": "the question text", "options": ["option A", "option B", "option C", "option D"], "correctIndex": 0, "solution": "a clear step-by-step explanation of how to reach the correct answer, 2-3 sentences"}
correctIndex is the 0-based index of the correct option. Double-check every answer.
Critical formatting rules: output must be strictly valid JSON. Never use a double-quote character inside any string value. Do not include a trailing comma after the last item.`;

  const systemPrompt = twinPrompt || `You are an exam-prep content mentor for iBuddie, an exam-prep app for Indian students.
Generate 6 multiple-choice practice questions for "${subject}" (${pucLabel} syllabus) written in the exact style and difficulty of past ${exam} exam papers — these are practice questions YOU are generating in that style, not claimed to be verbatim reproductions of real historical papers.
${scopeLine}
Include a mix of difficulty levels.
Respond with ONLY a raw JSON array — no markdown code fences, no commentary, no text before or after it. Each item must have exactly this shape:
{"topic": "short topic name", "difficulty": "Easy, Medium, or Hard", "question": "the question text", "options": ["option A", "option B", "option C", "option D"], "correctIndex": 0, "solution": "a clear step-by-step explanation of how to reach the correct answer, 2-3 sentences"}
correctIndex is the 0-based index of the correct option.
Critical formatting rules: output must be strictly valid JSON. Never use a double-quote character inside any string value (rewrite the sentence to avoid quoting anything). Keep every field concise. Do not include a trailing comma after the last item.`;

  try {
    const result = await callModel("pyq", {
      system: systemPrompt,
      onUsage: g.logUsage,
      messages: [{ role: "user", content: based.length ? "Write the new questions now." : "Generate the practice questions now." }],
    });

    if (!result.ok) return busy(result.status);

    const text = result.text;
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error("Model did not return a JSON array");

    let questions;
    try {
      questions = JSON.parse(jsonMatch[0]);
    } catch (parseErr) {
      console.error("Strict JSON parse failed, attempting repair:", parseErr.message);
      questions = repairAndParseQuestions(jsonMatch[0]);
    }

    if (!Array.isArray(questions) || questions.length === 0) throw new Error("Empty question list");
    if (based.length) {
      // Same order as asked; label each with the real question it's modelled on.
      questions = questions.slice(0, based.length).map((q, i) => ({ ...q, basedOn: { paper: based[i].paper, index: based[i].index } }));
      // Keep them in the content bank as "unchecked"; once checked they're reused for free.
      if (chapter) reportToServer(req, "bank", { action: "save", exam, subject, chapter, questions }, context);
    }

    await g.commit();
    return new Response(JSON.stringify({ questions }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("PYQ generation failed:", err);
    return new Response(JSON.stringify({ error: "Could not load practice questions. Please try again." }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}