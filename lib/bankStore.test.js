import test from "node:test";
import assert from "node:assert/strict";
import { createBankStore, memoryBlob, shardOf, countStatuses } from "./bankStore.js";
import { pickIds } from "./bank.js";

const q = (over) => ({ exam: "NEET", subject: "Physics", puc: "1st", chapter: "Kinematics", chKey: "1_02", question: "q", options: ["a", "b", "c", "d"], correctIndex: 0, status: "verified", ...over });

test("shards: one file per chapter, paper, or exam+subject", () => {
  assert.equal(shardOf("questionBank", q()), "NEET_Physics_1_02");
  assert.equal(shardOf("questionBank", q({ chKey: null })), "NEET_Physics_misc");
  assert.equal(shardOf("pyqSolutions", { paper: "NEET_2026_Physics_50" }), "NEET_2026_Physics_50");
  assert.equal(shardOf("importantTopics", { exam: "KCET", subject: "Biology" }), "KCET_Biology");
  assert.deepEqual(countStatuses({ a: { status: "verified" }, b: { status: "verified" }, c: { status: "unchecked" } }), { verified: 2, unchecked: 1 });
});

test("writes keep the index and catalog in step with statuses", async () => {
  const store = createBankStore(memoryBlob());
  await store.writeDocs([
    { collection: "questionBank", id: "q1", data: q() },
    { collection: "questionBank", id: "q2", data: q({ status: "unchecked" }) },
    { collection: "questionBank", id: "q3", data: q({ chKey: "1_03", chapter: "Laws of Motion" }) },
  ]);
  let idx = await store.getIndex("NEET", "Physics");
  assert.deepEqual(idx.chapters["1_02"].ids, ["q1"]);
  assert.deepEqual(idx.chapters["1_03"].ids, ["q3"]);
  // Verify q2, un-verify q1 (merge keeps the other fields).
  await store.writeDocs([
    { collection: "questionBank", id: "q2", merge: true, data: { status: "verified" } , shard: "NEET_Physics_1_02" },
    { collection: "questionBank", id: "q1", merge: true, data: { status: "rejected" }, shard: "NEET_Physics_1_02" },
  ]);
  idx = await store.getIndex("NEET", "Physics");
  assert.deepEqual(idx.chapters["1_02"].ids, ["q2"]);
  const shard = await store.readShard("questionBank", "NEET_Physics_1_02");
  assert.equal(shard.q1.question, "q");
  const cat = await store.catalog();
  assert.deepEqual(cat.shards["questionBank/NEET_Physics_1_02"].counts, { verified: 1, rejected: 1 });
  assert.equal(cat.shards["questionBank/NEET_Physics_1_02"].exam, "NEET");
  // Serving: pick from the index, read only the needed chapter files.
  const { ids } = pickIds(idx, { count: 5 });
  const docs = await store.getQuestions("NEET", "Physics", ids, idx);
  assert.deepEqual(docs.map((d) => d.id).sort(), ["q2", "q3"]);
  assert.equal((await store.shardsOf("questionBank", { status: "rejected" })).length, 1);
  assert.equal((await store.allDocs("questionBank")).length, 3);
});

test("a write that loses a race is retried, not lost", async () => {
  const blob = memoryBlob();
  const store = createBankStore(blob);
  await store.writeDocs([{ collection: "pyqSolutions", id: "P-0", data: { paper: "P", index: 0, status: "verified" } }]);
  // Someone else writes between our read and our write, once.
  const put = blob.put.bind(blob);
  let raced = false;
  blob.put = async (key, text, cond) => {
    if (!raced && key.includes("pyqSolutions")) {
      raced = true;
      await put(key, JSON.stringify({ docs: { "P-0": { paper: "P", index: 0, status: "verified" }, "P-1": { paper: "P", index: 1, status: "verified" } } }), { ifMatch: (await blob.get(key)).etag });
    }
    return put(key, text, cond);
  };
  await store.writeDocs([{ collection: "pyqSolutions", id: "P-2", data: { paper: "P", index: 2, status: "unchecked" } }]);
  assert.deepEqual(Object.keys(await store.readShard("pyqSolutions", "P")).sort(), ["P-0", "P-1", "P-2"]);
});

test("unsafe shard or id names are refused", async () => {
  const store = createBankStore(memoryBlob());
  await assert.rejects(store.writeDocs([{ collection: "questionBank", id: "../x", data: q() }]));
  assert.deepEqual(await store.readShard("questionBank", "../../etc"), {});
});
