import { BANK_COLLECTIONS, STATUSES, STATUS, EXAMS, EXAM_SUBJECTS, findChapter, cleanQuestion, cleanTopicChapter } from "../../lib/bank.js";
import { bankStore } from "../../lib/bankR2.js";
import { HttpError, requireId, str } from "./shared.js";
import { logAdmin } from "./log.js";

// Content bank page (AI_COST_PLAN_SPEC.md §6.4): spot-check and edit the pre-generated
// questions, PYQ solutions and important topics. "needsReview" items — where the two models
// disagreed — are hidden from students until someone here sets them to verified (or fixes and
// verifies them). Setting a question's status also adds it to / removes it from the index.
// Everything lives in the content bank's own R2 bucket (lib/bankStore.js).

const PAGE = 25;
const MAX_ADD = 50; // questions per "Add questions" save

function requireCollection(c) {
  if (!BANK_COLLECTIONS.includes(c)) throw new HttpError(400, "Unknown collection.");
  return c;
}

function requireStatus(s) {
  if (!STATUSES.includes(s)) throw new HttpError(400, "Unknown status.");
  return s;
}

// The fields an admin may change, per collection, cleaned like the script cleans model output.
function editedFields(collection, item) {
  if (collection === "questionBank") {
    const q = cleanQuestion(item);
    if (!q) throw new HttpError(400, "A question needs text, four different options and a correct answer.");
    return { ...q, difficulty: q.difficulty || "Medium" };
  }
  if (collection === "pyqSolutions") {
    const solution = str(item?.solution, 4000);
    if (!solution) throw new HttpError(400, "The solution can't be empty.");
    return { solution };
  }
  const c = cleanTopicChapter(item);
  if (!c) throw new HttpError(400, "Add at least one topic.");
  return c;
}

export const BANK_ACTIONS = {
  // { exam, subject } → { chapters: { "1st": { name: verifiedCount }, "2nd": {…} } } for the
  // Add questions form, so the team can see which chapters still need questions.
  async "bank-chapter-counts"({ exam, subject }) {
    if (!EXAMS.includes(exam)) throw new HttpError(400, "Unknown exam.");
    const subj = str(subject, 40);
    const index = await bankStore.getIndex(exam, subj, { fresh: true });
    const chapters = { "1st": {}, "2nd": {} };
    for (const c of Object.values(index?.chapters || {})) {
      if (c?.puc && c.chapter && chapters[c.puc]) chapters[c.puc][c.chapter] = (c.ids || []).length;
    }
    return { chapters };
  },

  // { exams[], subject, puc, chapter, questions[] } — written by the team, so they go straight
  // in as "verified" (students get them in mock and chapter tests at once), one copy per exam.
  async "bank-add"({ exams, subject, puc, chapter, questions }, admin) {
    const subj = str(subject, 40);
    const examList = [...new Set(Array.isArray(exams) ? exams : [])];
    if (!examList.length) throw new HttpError(400, "Pick at least one exam.");
    for (const ex of examList) {
      if (!EXAMS.includes(ex)) throw new HttpError(400, "Unknown exam.");
      if (!EXAM_SUBJECTS[ex].includes(subj)) throw new HttpError(400, `${subj || "That subject"} isn't part of ${ex}.`);
    }
    const ch = findChapter(subj, str(chapter, 200), puc === "1st" || puc === "2nd" ? puc : undefined);
    if (!ch) throw new HttpError(400, "Pick a chapter from the syllabus.");
    const list = Array.isArray(questions) ? questions : [];
    if (!list.length) throw new HttpError(400, "Add at least one question.");
    if (list.length > MAX_ADD) throw new HttpError(400, `At most ${MAX_ADD} questions at a time.`);
    const cleaned = list.map((q, i) => {
      const c = cleanQuestion(q);
      if (!c) throw new HttpError(400, `Question ${i + 1} needs text, four different options and a correct answer.`);
      return { ...c, difficulty: c.difficulty || "Medium" };
    });

    const now = Date.now();
    const by = admin.email || admin.uid;
    const items = examList.flatMap((exam) => cleaned.map((q) => ({
      collection: "questionBank",
      id: `a-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
      data: { ...q, exam, subject: subj, puc: ch.puc, chapter: ch.chapter, chKey: ch.chKey, status: STATUS.VERIFIED, source: "admin", createdBy: by, createdAt: now, reviewedBy: by, reviewedAt: now },
    })));
    await bankStore.writeDocs(items);
    await logAdmin(admin, "bank-add", `${subj} · ${ch.puc} PUC · ${ch.chapter}`, { exams: examList, questions: cleaned.length });
    return { added: items.length };
  },

  async "bank-summary"() {
    const counts = Object.fromEntries(BANK_COLLECTIONS.map((c) => [c, Object.fromEntries(STATUSES.map((s) => [s, 0]))]));
    const cat = await bankStore.catalog({ fresh: true });
    for (const [g, s] of Object.entries(cat.shards || {})) {
      const c = g.split("/")[0];
      if (!counts[c]) continue;
      for (const st of STATUSES) counts[c][st] += s.counts?.[st] || 0;
    }
    return { counts };
  },

  async "bank-list"({ collection, status, exam, subject, after }) {
    const c = requireCollection(collection);
    const st = requireStatus(status);
    if (exam && !EXAMS.includes(exam)) throw new HttpError(400, "Unknown exam.");
    const filter = c === "pyqSolutions" ? { status: st } : { status: st, exam: exam || undefined, subject: subject ? str(subject, 40) : undefined };
    // Cursor: "<shard>|<id>" of the last item shown.
    const [afterShard, afterId] = after ? String(after).split("|") : ["", ""];
    const items = [];
    let more = false;
    for (const s of await bankStore.shardsOf(c, { ...filter, fresh: true })) {
      if (afterShard && s.shard < afterShard) continue;
      const docs = await bankStore.readShard(c, s.shard, { fresh: true });
      const ids = Object.keys(docs).filter((id) => docs[id].status === st && (s.shard !== afterShard || id > afterId)).sort();
      for (const id of ids) {
        if (items.length === PAGE) { more = true; break; }
        items.push({ id, shard: s.shard, ...docs[id] });
      }
      if (more) break;
    }
    const last = items.at(-1);
    return { items, next: more && last ? `${last.shard}|${last.id}` : null };
  },

  // { collection, id, item?, status } — item edits the content; status moves it.
  async "bank-save"({ collection, id, shard, item, status }, admin) {
    const c = requireCollection(collection);
    const docId = requireId(id);
    const sh = requireId(shard, "shard");
    const newStatus = requireStatus(status);
    const docs = await bankStore.readShard(c, sh, { fresh: true });
    if (!docs[docId]) throw new HttpError(404, "That item is gone.");
    const fields = item ? editedFields(c, item) : {};
    await bankStore.writeDocs([{ collection: c, shard: sh, id: docId, merge: true, data: { ...docs[docId], ...fields, status: newStatus, reviewedBy: admin.email || admin.uid, reviewedAt: Date.now() } }]);
    await logAdmin(admin, "bank-save", `${c}/${docId}`, { status: newStatus, edited: Boolean(item) });
    return { ok: true };
  },
};
