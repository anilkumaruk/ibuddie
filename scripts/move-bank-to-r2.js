// One-time copy of the content bank from Firestore to its own R2 bucket (lib/bankR2.js).
//
//   node --env-file=.env.local scripts/move-bank-to-r2.js          show what would be copied
//   node --env-file=.env.local scripts/move-bank-to-r2.js --yes    copy it, then check the counts
//
// Copies questionBank, pyqSolutions and importantTopics (the index is rebuilt from the
// questions' statuses). Safe to run again: docs are overwritten with the same data. The
// Firestore copies are left in place as a backup; delete them by hand once the app has run
// on R2 for a while.

import { adminDb } from "../lib/firebaseadmin.js";
import { bankStore, bankR2Configured } from "../lib/bankR2.js";
import { BANK_COLLECTIONS } from "../lib/bank.js";

if (!bankR2Configured()) {
  console.error("Add BANK_R2_ACCOUNT_ID, BANK_R2_ACCESS_KEY_ID, BANK_R2_SECRET_ACCESS_KEY and BANK_R2_BUCKET to .env.local first.");
  process.exit(1);
}
const write = process.argv.includes("--yes");

const source = {};
for (const c of BANK_COLLECTIONS) {
  const snap = await adminDb.collection(c).get();
  source[c] = snap.docs.map((d) => ({ collection: c, id: d.id, data: d.data() }));
  console.log(`${c.padEnd(16)} ${String(source[c].length).padStart(6)} docs in Firestore`);
}
if (!write) {
  console.log("\nDry run. Add --yes to copy them to the content bank R2 bucket.");
  process.exit(0);
}

for (const c of BANK_COLLECTIONS) {
  const items = source[c];
  for (let i = 0; i < items.length; i += 200) {
    await bankStore.writeDocs(items.slice(i, i + 200));
    process.stdout.write(`\r${c}: ${Math.min(i + 200, items.length)}/${items.length}   `);
  }
  process.stdout.write("\n");
}

// Check: every doc is in R2 with the same status.
let bad = 0;
for (const c of BANK_COLLECTIONS) {
  const inR2 = new Map((await bankStore.allDocs(c)).map((d) => [d.id, d]));
  for (const { id, data } of source[c]) {
    if (inR2.get(id)?.status !== data.status) {
      bad++;
      if (bad <= 10) console.error(`  missing or different: ${c}/${id}`);
    }
  }
  console.log(`${c.padEnd(16)} ${String(inR2.size).padStart(6)} docs in R2`);
}
console.log(bad ? `\n${bad} docs didn't copy — run again.` : "\nAll copied. The Firestore copies are still there as a backup.");
process.exit(bad ? 1 : 0);
