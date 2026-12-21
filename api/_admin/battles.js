import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { readBoard } from "../../lib/battleBoard.js";
import { rankBoard, isMonth } from "../../lib/battle.js";
import { HttpError, str, requireId } from "./shared.js";
import { logAdmin } from "./log.js";

// Battle leaderboard page: any month's top 50 (with contact details, for handing out prizes),
// the month's prize text students see, who got their prize, and hiding students (cheats, test
// accounts) from every leaderboard. Collections are described in lib/battle.js.

const monthOf = (v) => {
  if (!isMonth(v)) throw new HttpError(400, "Pick a month.");
  return v;
};
const HIDDEN = () => adminDb.collection("battleBoardHidden");

async function contacts(uids) {
  if (!uids.length) return {};
  const res = await adminAuth.getUsers(uids.map((uid) => ({ uid }))).catch(() => ({ users: [] }));
  return Object.fromEntries(res.users.map((u) => [u.uid, { email: u.email || "", phone: u.phoneNumber || "" }]));
}

export const BATTLE_ACTIONS = {
  async "battle-board"(body) {
    const month = monthOf(body.month);
    const [{ meta, rows }, hiddenSnap] = await Promise.all([readBoard(month, { limit: 50, hidden: new Set() }), HIDDEN().get()]);
    const hidden = new Set(hiddenSnap.docs.map((d) => d.id));
    const ranked = new Map(rankBoard(rows, hidden).map((r) => [r.uid, r.rank]));
    const list = rows.slice(0, 50);
    const who = await contacts(list.map((r) => r.uid));
    return {
      month,
      prize: meta.prize || "",
      winners: meta.winners || {},
      rows: list.map((r) => ({
        uid: r.uid, name: r.name, points: r.points || 0, wins: r.wins || 0, draws: r.draws || 0, losses: r.losses || 0, battles: r.battles || 0,
        rank: ranked.get(r.uid) || null, hidden: hidden.has(r.uid), ...(who[r.uid] || {}),
      })),
      hiddenList: hiddenSnap.docs.map((d) => ({ uid: d.id, ...d.data() })),
    };
  },

  async "battle-prize-save"(body, admin) {
    const month = monthOf(body.month);
    const prize = str(body.prize, 300);
    await adminDb.collection("battleBoard").doc(month).set({ prize, prizeBy: admin.email, prizeAt: Date.now() }, { merge: true });
    await logAdmin(admin, "battle-prize-save", month, { prize });
    return { ok: true };
  },

  async "battle-winner-save"(body, admin) {
    const month = monthOf(body.month);
    const uid = requireId(body.uid, "uid");
    const place = [1, 2, 3].includes(Number(body.place)) ? Number(body.place) : null;
    const entry = { place, name: str(body.name, 60), given: !!body.given, givenAt: body.given ? Date.now() : null, note: str(body.note, 200), by: admin.email };
    await adminDb.collection("battleBoard").doc(month).set({ winners: { [uid]: entry } }, { merge: true });
    await logAdmin(admin, "battle-winner-save", `${month}/${uid}`, { given: entry.given, place });
    return { ok: true };
  },

  async "battle-hide"(body, admin) {
    const uid = requireId(body.uid, "uid");
    if (body.hide) await HIDDEN().doc(uid).set({ name: str(body.name, 60), at: Date.now(), by: admin.email });
    else await HIDDEN().doc(uid).delete();
    await logAdmin(admin, body.hide ? "battle-hide" : "battle-unhide", uid);
    return { ok: true };
  },
};
