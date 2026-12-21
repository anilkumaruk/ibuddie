import { adminDb } from "./firebaseadmin.js";
import { rankBoard, BOARD_SIZE } from "./battle.js";

// Reads one month's battle leaderboard (see lib/battle.js for the collections). Server only:
// used by /api/battle (students) and the admin panel. hidden: a Set of uids to leave out;
// read from battleBoardHidden when not given.
export async function readBoard(month, { limit = BOARD_SIZE, hidden } = {}) {
  const ref = adminDb.collection("battleBoard").doc(month);
  const [meta, top, hiddenSnap] = await Promise.all([
    ref.get(),
    ref.collection("players").orderBy("points", "desc").limit(limit + 40).get(),
    hidden ? Promise.resolve(null) : adminDb.collection("battleBoardHidden").get(),
  ]);
  const hide = hidden || new Set(hiddenSnap.docs.map((d) => d.id));
  return { ref, meta: meta.exists ? meta.data() : {}, rows: rankBoard(top.docs.map((d) => d.data()), hide), hide };
}

