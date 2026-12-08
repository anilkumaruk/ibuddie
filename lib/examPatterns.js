// How each exam actually asks and marks its MCQs. Shared by the app (timer, marking, results)
// and the question writers (/api/mock-test live, scripts/build-content-bank.js for the bank),
// so a "NEET test" in iBuddie looks, times and scores like NEET.
//
//   secondsPerQuestion — the real paper's time ÷ its questions
//   correct / wrong    — marks per answer; unanswered is always 0
//   styles             — the question formats the paper uses: share (%), `how` (the exact
//                        wording students will meet), `subjects` (only these subjects)
//   mix                — Easy / Medium / Hard share for a test

const ASSERTION = 'Write: "Given below are two statements: one is labelled as Assertion (A) and the other is labelled as Reason (R).\\nAssertion (A): …\\nReason (R): …\\nIn the light of the above statements, choose the correct answer from the options given below." Options, exactly: "Both (A) and (R) are true and (R) is the correct explanation of (A)" · "Both (A) and (R) are true but (R) is not the correct explanation of (A)" · "(A) is true but (R) is false" · "(A) is false but (R) is true"';
const STATEMENTS = 'Write: "Given below are two statements:\\nStatement I: …\\nStatement II: …\\nIn the light of the above statements, choose the most appropriate answer from the options given below." Options, exactly: "Both Statement I and Statement II are correct" · "Both Statement I and Statement II are incorrect" · "Statement I is correct but Statement II is incorrect" · "Statement I is incorrect but Statement II is correct"';
const MATCH = 'Write "Match List-I with List-II", then List-I as "A. … B. … C. … D. …" and List-II as "I. … II. … III. … IV. …" on separate lines, then "Choose the correct answer from the options given below." Each option is a full mapping such as "A-III, B-I, C-IV, D-II"';
const MULTI = 'List 4–5 statements as "A. … B. … C. … D. …" on separate lines, then either "Choose the correct answer from the options given below." with options like "A, B and D only", or "How many of the above statements are correct?" with options "One" · "Two" · "Three" · "Four"';

export const EXAM_PATTERNS = {
  NEET: {
    name: "NEET (UG)",
    paper: "180 questions in 180 minutes — Physics 45, Chemistry 45, Biology 90",
    secondsPerQuestion: 60,
    correct: 4,
    wrong: -1,
    mix: { Easy: 30, Medium: 50, Hard: 20 },
    level: "NCERT-based, but tests exact understanding of NCERT lines, exceptions and conditions; numericals are 1–3 steps with clean values; distractors are the common misconceptions.",
    styles: [
      { name: "Direct conceptual or factual MCQ", share: 30 },
      { name: "Short numerical (1–3 steps)", share: 25, subjects: ["Physics", "Chemistry"] },
      { name: "Assertion–Reason", share: 10, how: ASSERTION },
      { name: "Statement I / Statement II", share: 10, how: STATEMENTS },
      { name: "Match List-I with List-II", share: 10, how: MATCH },
      { name: "Multiple statements", share: 15, how: MULTI },
    ],
  },
  JEE: {
    name: "JEE Main",
    paper: "75 questions in 180 minutes — 25 each in Physics, Chemistry and Mathematics",
    secondsPerQuestion: 144,
    correct: 4,
    wrong: -1,
    mix: { Easy: 20, Medium: 50, Hard: 30 },
    level: "Problem-solving: most questions combine two ideas or need several steps; numericals dominate in Physics and Mathematics; Chemistry mixes numericals with NCERT-exact concepts.",
    styles: [
      { name: "Multi-step numerical or problem", share: 55, subjects: ["Physics", "Chemistry", "Mathematics"] },
      { name: "Direct conceptual MCQ", share: 20 },
      { name: "Statement I / Statement II", share: 10, how: STATEMENTS },
      { name: "Match List-I with List-II", share: 10, how: MATCH },
      { name: "Assertion–Reason", share: 5, how: ASSERTION },
    ],
  },
  KCET: {
    name: "Karnataka CET",
    paper: "60 questions in 80 minutes per subject",
    secondsPerQuestion: 80,
    correct: 1,
    wrong: 0,
    mix: { Easy: 40, Medium: 45, Hard: 15 },
    level: "Karnataka PUC textbook-based and fast: direct formula application, standard results, definitions and facts; numericals are short with clean values.",
    styles: [
      { name: "Direct formula application / short numerical", share: 40, subjects: ["Physics", "Chemistry", "Mathematics"] },
      { name: "Direct conceptual or factual MCQ", share: 45 },
      { name: "Statement-based (which of the following is correct/incorrect)", share: 15 },
    ],
  },
  Boards: {
    name: "Karnataka 2nd PUC board exam (MCQ section)",
    paper: "one-mark MCQs in the board paper",
    secondsPerQuestion: 60,
    correct: 1,
    wrong: 0,
    mix: { Easy: 50, Medium: 40, Hard: 10 },
    level: "Textbook-level, one idea per question: definitions, units, laws, standard examples, simple one-step calculations.",
    styles: [
      { name: "Direct textbook MCQ (definition, law, unit, example)", share: 70 },
      { name: "One-step calculation", share: 20, subjects: ["Physics", "Chemistry", "Mathematics"] },
      { name: "Which of the following is correct/incorrect", share: 10 },
    ],
  },
};

export const examPattern = (exam) => EXAM_PATTERNS[exam] || EXAM_PATTERNS.NEET;

// "+4 / −1" or "+1, no negative marking"
export function markingText(exam) {
  const p = examPattern(exam);
  return p.wrong ? `+${p.correct} / −${Math.abs(p.wrong)}` : `+${p.correct}, no negative marking`;
}

// answers: { [index]: optionIndex } → { correct, wrong, unanswered, marks, maxMarks }
export function scoreTest(questions, answers, exam) {
  const p = examPattern(exam);
  let correct = 0;
  let wrong = 0;
  questions.forEach((q, i) => {
    if (answers[i] === undefined) return;
    if (answers[i] === q.correctIndex) correct++;
    else wrong++;
  });
  return {
    correct,
    wrong,
    unanswered: questions.length - correct - wrong,
    marks: correct * p.correct + wrong * p.wrong,
    maxMarks: questions.length * p.correct,
  };
}

// The writer's instructions for one exam: its level, its formats with exact wording, and the
// difficulty mix. `subject` drops formats that don't fit (no numericals in Biology).
export function examQuestionRules(exam, subject) {
  const p = examPattern(exam);
  const styles = p.styles.filter((st) => !st.subjects || !subject || st.subjects.includes(subject));
  const total = styles.reduce((n, st) => n + st.share, 0) || 1;
  const lines = styles.map((st) => `  - ${st.name}: about ${Math.round((st.share / total) * 100)}%${st.how ? `\n    ${st.how}` : ""}`);
  const mix = Object.entries(p.mix).map(([d, n]) => `${d} ${n}%`).join(", ");
  return `Exam: ${p.name} (${p.paper}).
Level: ${p.level}
Question formats to mix, in roughly these shares:
${lines.join("\n")}
Difficulty mix across the set: ${mix}. "Hard" means hard for a well-prepared ${exam} student, not obscure.
Each question should feel like it could appear in a real ${exam} paper: same length, wording, traps and option style.
Put line breaks inside "question" as \\n (statements, lists, Assertion/Reason each on their own line).`;
}
