// Content bank storage: JSON files in its own Cloudflare R2 bucket (lib/bankR2.js), not
// Firestore. Pure logic over a small blob adapter so it unit-tests without R2:
//   blob.get(key, { fresh }) → { text, etag } | null
//   blob.put(key, text, { ifMatch?, ifNoneMatch? }) → true, or false when the condition failed
//
// Files (one "shard" holds many docs, so a chapter is one read):
//   bank/questionBank/{exam}_{subject}_{chKey|misc}.json   { docs: { [id]: question } }
//   bank/pyqSolutions/{paperKey}.json                       { docs: { [paperKey-index]: solution } }
//   bank/importantTopics/{exam}_{subject}.json              { docs: { [t-…]: chapter topics } }
//   bank/index/{exam}_{subject}.json    verified question ids per chapter (was bankIndex)
//   bank/catalog.json                   { shards: { "questionBank/NEET_Physics_1_04": { exam, subject, counts: { verified: 12, … } } } }
//
// Every write is read → change → write-if-unchanged (ETag), retried, so two writers can't
// overwrite each other. bankSeen (per student) stays in Firestore.

import { indexDocId, MISC_KEY, STATUS } from "./bank.js";

export const BANK_PREFIX = "bank";
export const shardOf = (collection, d) => {
  if (collection === "questionBank") return `${d.exam}_${d.subject}_${d.chKey || MISC_KEY}`;
  if (collection === "pyqSolutions") return String(d.paper);
  return `${d.exam}_${d.subject}`;
};
const shardFile = (collection, shard) => `${BANK_PREFIX}/${collection}/${shard}.json`;
const indexFile = (exam, subject) => `${BANK_PREFIX}/index/${indexDocId(exam, subject)}.json`;
const CATALOG = `${BANK_PREFIX}/catalog.json`;
const SAFE = /^[A-Za-z0-9_.-]{1,120}$/;

export function countStatuses(docs) {
  const counts = {};
  for (const d of Object.values(docs || {})) counts[d.status || "none"] = (counts[d.status || "none"] || 0) + 1;
  return counts;
}

export function createBankStore(blob) {
  const read = async (key, fresh) => {
    const r = await blob.get(key, { fresh });
    return r ? { data: JSON.parse(r.text), etag: r.etag } : { data: null, etag: null };
  };

  // Read → change → write-if-unchanged. fn(current|null) returns the new value.
  async function update(key, fn) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const cur = await read(key, true);
      const next = fn(cur.data);
      const ok = await blob.put(key, JSON.stringify(next), cur.etag ? { ifMatch: cur.etag } : { ifNoneMatch: "*" });
      if (ok) return next;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1) + Math.random() * 100));
    }
    throw Object.assign(new Error(`Busy writing ${key}, try again`), { status: 503 });
  }

  async function readShard(collection, shard, { fresh = false } = {}) {
    if (!SAFE.test(shard)) return {};
    return (await read(shardFile(collection, shard), fresh)).data?.docs || {};
  }

  async function catalog({ fresh = false } = {}) {
    return (await read(CATALOG, fresh)).data || { shards: {} };
  }

  async function getIndex(exam, subject, { fresh = false } = {}) {
    return (await read(indexFile(exam, subject), fresh)).data;
  }

  // Docs by id for one exam+subject, using the index to find each id's chapter file.
  async function getQuestions(exam, subject, ids, index) {
    const where = new Map();
    for (const [chKey, c] of Object.entries(index?.chapters || {})) for (const id of c.ids || []) where.set(id, chKey);
    const chKeys = [...new Set(ids.map((id) => where.get(id)).filter(Boolean))];
    const shards = await Promise.all(chKeys.map((k) => readShard("questionBank", `${exam}_${subject}_${k}`)));
    const all = Object.assign({}, ...shards);
    return ids.filter((id) => all[id]).map((id) => ({ id, ...all[id] }));
  }

  // items: [{ collection, id, data, merge? }] → writes each shard once, then the question
  // indexes, then the catalog counts.
  async function writeDocs(items) {
    const groups = new Map();
    for (const it of items) {
      const shard = it.shard || shardOf(it.collection, it.data);
      if (!SAFE.test(shard) || !SAFE.test(it.id)) throw new Error(`Bad id ${it.collection}/${shard}/${it.id}`);
      const g = `${it.collection}/${shard}`;
      if (!groups.has(g)) groups.set(g, { collection: it.collection, shard, items: [] });
      groups.get(g).items.push(it);
    }
    const counts = {};
    const indexChanges = new Map(); // exam_subject → { exam, subject, chapters: { chKey: { puc, chapter, add:Set, remove:Set } } }
    for (const [g, { collection, shard, items: list }] of groups) {
      const finals = [];
      const next = await update(shardFile(collection, shard), (cur) => {
        const docs = { ...(cur?.docs || {}) };
        finals.length = 0;
        for (const { id, data, merge } of list) {
          docs[id] = merge ? { ...(docs[id] || {}), ...data } : data;
          finals.push([id, docs[id]]);
        }
        return { docs, updatedAt: Date.now() };
      });
      const sample = Object.values(next.docs)[0] || {};
      counts[g] = { exam: sample.exam || null, subject: sample.subject || null, counts: countStatuses(next.docs) };
      if (collection !== "questionBank") continue;
      for (const [id, d] of finals) {
        if (!d.exam || !d.subject) continue;
        const k = indexDocId(d.exam, d.subject);
        if (!indexChanges.has(k)) indexChanges.set(k, { exam: d.exam, subject: d.subject, chapters: {} });
        const chKey = d.chKey || MISC_KEY;
        const c = (indexChanges.get(k).chapters[chKey] ||= { puc: d.puc || null, chapter: d.chapter || null, add: new Set(), remove: new Set() });
        if (d.status === STATUS.VERIFIED) { c.add.add(id); c.remove.delete(id); } else { c.remove.add(id); c.add.delete(id); }
      }
    }
    for (const { exam, subject, chapters } of indexChanges.values()) {
      await update(indexFile(exam, subject), (cur) => {
        const out = { exam, subject, chapters: { ...(cur?.chapters || {}) }, updatedAt: Date.now() };
        for (const [chKey, ch] of Object.entries(chapters)) {
          const prev = out.chapters[chKey] || { puc: ch.puc, chapter: ch.chapter, ids: [] };
          const ids = [...new Set([...(prev.ids || []).filter((id) => !ch.remove.has(id)), ...ch.add])];
          out.chapters[chKey] = { puc: prev.puc || ch.puc, chapter: prev.chapter || ch.chapter, ids };
        }
        return out;
      });
    }
    if (Object.keys(counts).length) {
      await update(CATALOG, (cur) => ({ shards: { ...(cur?.shards || {}), ...counts }, updatedAt: Date.now() }));
    }
  }

  // Every shard of a collection (optionally one exam / subject), from the catalog.
  async function shardsOf(collection, { exam, subject, status, fresh = false } = {}) {
    const cat = await catalog({ fresh });
    return Object.entries(cat.shards)
      .filter(([g, s]) => g.startsWith(`${collection}/`) && (!exam || s.exam === exam) && (!subject || s.subject === subject) && (!status || s.counts?.[status] > 0))
      .map(([g, s]) => ({ shard: g.slice(collection.length + 1), ...s }))
      .sort((a, b) => a.shard.localeCompare(b.shard));
  }

  // All docs of a collection as [{ id, shard, ...data }] (scripts and the admin list).
  async function allDocs(collection, filter = {}) {
    const out = [];
    for (const s of await shardsOf(collection, { ...filter, fresh: true })) {
      const docs = await readShard(collection, s.shard, { fresh: true });
      for (const [id, d] of Object.entries(docs)) out.push({ id, shard: s.shard, ...d });
    }
    return out;
  }

  return { readShard, catalog, getIndex, getQuestions, writeDocs, shardsOf, allDocs, update };
}

// In-memory blob for tests and dry runs.
export function memoryBlob() {
  const files = new Map();
  let n = 0;
  return {
    files,
    async get(key) {
      const f = files.get(key);
      return f ? { text: f.text, etag: f.etag } : null;
    },
    async put(key, text, { ifMatch, ifNoneMatch } = {}) {
      const cur = files.get(key);
      if (ifNoneMatch === "*" && cur) return false;
      if (ifMatch && (!cur || cur.etag !== ifMatch)) return false;
      files.set(key, { text, etag: `"e${++n}"` });
      return true;
    },
  };
}
