// Removes the old AI-generated "blackboard" lectures (AI Lecture now shows only video lessons).
//
// What it touches — and nothing else:
//   Firestore: lectures, lectureExplanations, lectureDrafts (every doc)
//   R2 + Firebase Storage: objects under "lectures/" (lecture + Explain Again audio)
// Video lessons live under "lesson-videos/" and in lessonVideos/{subject}; they are never touched.
//
// Usage:
//   node scripts/delete-ai-lectures.js          # dry run: counts only, deletes nothing
//   node scripts/delete-ai-lectures.js --yes    # deletes permanently (no undo)

import fs from "fs";
import { AwsClient } from "aws4fetch";

for (const line of (() => { try { return fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n"); } catch { return []; } })()) {
  const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
}

const { adminDb, adminStorage } = await import("../lib/firebaseadmin.js");

const DELETE = process.argv.includes("--yes");
const COLLECTIONS = ["lectures", "lectureExplanations", "lectureDrafts"];
const PREFIX = "lectures/";

const r2 = (() => {
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET_NAME: bucket } = process.env;
  if (!account || !id || !secret || !bucket) return null;
  return { base: `https://${account}.r2.cloudflarestorage.com/${bucket}`, client: new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: "s3", region: "auto" }) };
})();

async function listR2() {
  if (!r2) return [];
  const keys = [];
  let token = "";
  do {
    const url = `${r2.base}?list-type=2&prefix=${encodeURIComponent(PREFIX)}${token ? `&continuation-token=${encodeURIComponent(token)}` : ""}`;
    const res = await r2.client.fetch(url);
    if (!res.ok) throw new Error(`R2 list failed: ${res.status} ${await res.text()}`);
    const xml = await res.text();
    for (const [, k] of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(k.replace(/&amp;/g, "&"));
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] || "") : "";
  } while (token);
  return keys.filter((k) => k.startsWith(PREFIX));
}

async function listFirebase() {
  try {
    const [files] = await adminStorage.getFiles({ prefix: PREFIX });
    return files;
  } catch (e) {
    console.log(`  (Firebase Storage not checked: ${e.message})`);
    return [];
  }
}

const docs = {};
for (const c of COLLECTIONS) docs[c] = (await adminDb.collection(c).select().get()).docs;
const r2Keys = await listR2();
const fbFiles = await listFirebase();

console.log(DELETE ? "DELETING:" : "Dry run — would delete:");
for (const c of COLLECTIONS) console.log(`  Firestore ${c}: ${docs[c].length} docs`);
console.log(`  R2 objects under ${PREFIX}: ${r2 ? r2Keys.length : "R2 not configured"}`);
console.log(`  Firebase Storage files under ${PREFIX}: ${fbFiles.length}`);
if (!DELETE) {
  console.log("\nNothing deleted. Run again with --yes to delete permanently.");
  process.exit(0);
}

for (const c of COLLECTIONS) {
  for (let i = 0; i < docs[c].length; i += 400) {
    const batch = adminDb.batch();
    for (const d of docs[c].slice(i, i + 400)) batch.delete(d.ref);
    await batch.commit();
  }
  console.log(`  deleted ${docs[c].length} ${c} docs`);
}
let n = 0;
for (const k of r2Keys) {
  const res = await r2.client.fetch(`${r2.base}/${k.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE" });
  if (res.ok || res.status === 404) n++;
  else console.error(`  R2 delete failed for ${k}: ${res.status}`);
}
console.log(`  deleted ${n} R2 objects`);
for (const f of fbFiles) await f.delete().catch((e) => console.error(`  Firebase delete failed for ${f.name}: ${e.message}`));
console.log(`  deleted ${fbFiles.length} Firebase Storage files`);
console.log("Done.");
process.exit(0);
