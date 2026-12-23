import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { userRow, filterUsers } from "../../lib/admin.js";
import { grantPro, revokePro, toCsv, USER_CSV_COLUMNS, istDateKey } from "../../lib/adminOps.js";
import { HttpError, allUserRows, forgetUserRows, requireId } from "./shared.js";
import { logAdmin } from "./log.js";
import { PAID_PLAN_IDS, SUBSCRIPTION_KEYS } from "../../lib/plans.js";
import { recentQuestions, ACTIVITY_LABELS } from "../../lib/activity.js";
import { monthKey } from "../../lib/usage.js";

// Users page actions: turn an account off/on, give or take away free Pro, export a CSV.

async function proUids() {
  const snaps = await Promise.all(SUBSCRIPTION_KEYS.map((t) => adminDb.collection("users").where(`subscriptions.${t}.active`, "==", true).select().get().catch(() => null)));
  const map = {};
  snaps.forEach((snap, i) => snap?.docs.forEach((d) => { map[d.id] = [...(map[d.id] || []), SUBSCRIPTION_KEYS[i]]; }));
  return map;
}

export const USER_ACTIONS = {
  // Disabling blocks new sign-ins and revokes refresh tokens, so the app signs them out
  // within the hour (an ID token already issued stays valid until it expires).
  async "user-disable"({ uid, disabled }, admin) {
    const id = requireId(uid, "uid");
    if (id === admin.uid) throw new HttpError(400, "You can't turn off your own account.");
    const user = await adminAuth.getUser(id).catch(() => null);
    if (!user) throw new HttpError(404, "No such user.");
    const off = disabled !== false;
    await adminAuth.updateUser(id, { disabled: off });
    if (off) await adminAuth.revokeRefreshTokens(id);
    forgetUserRows();
    await logAdmin(admin, off ? "user-disable" : "user-enable", id, { email: user.email || user.phoneNumber || "" });
    return { ok: true, user: userRow({ ...user, disabled: off }) };
  },

  async "user-pro"({ uid, tier, days, revoke }, admin) {
    const id = requireId(uid, "uid");
    if (!PAID_PLAN_IDS.includes(tier)) throw new HttpError(400, "plan must be starter, pro or elite");
    const ref = adminDb.collection("users").doc(id);
    const value = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const current = snap.exists ? snap.data().subscriptions?.[tier] : null;
      let next;
      try {
        next = revoke ? revokePro(current, admin.email) : grantPro(current, days, admin.email);
      } catch (e) {
        throw new HttpError(400, e.message);
      }
      // Nested object + merge (never a dotted key — set() would store "subscriptions.x" literally).
      tx.set(ref, { subscriptions: { [tier]: next } }, { merge: true });
      return next;
    });
    await logAdmin(admin, revoke ? "pro-revoke" : "pro-grant", id, { tier, days: revoke ? 0 : Number(days), until: value.expiresAt });
    return { ok: true, subscription: value };
  },

  // A student's latest questions (their saved chats), what they did recently, and this
  // month's AI use. Opening it is logged, since it shows what the student typed.
  async "user-activity"({ uid }, admin) {
    const id = requireId(uid, "uid");
    const [convs, act, usage] = await Promise.all([
      adminDb.collection("users").doc(id).collection("conversations").orderBy("ts", "desc").limit(5).get(),
      adminDb.collection("activity").doc(id).get(),
      adminDb.collection("aiUsage").doc(id).get(),
    ]);
    const u = usage.exists ? usage.data() : {};
    const month = monthKey();
    const events = (act.exists ? act.data().events || [] : []).slice().reverse()
      .map((e) => ({ at: e.at, label: ACTIVITY_LABELS[e.what] || e.what, n: e.n || 1, inr: e.inr || 0 }));
    await logAdmin(admin, "user-activity", id);
    return {
      questions: recentQuestions(convs.docs.map((d) => d.data()), 5),
      events,
      month: { calls: u.costCalls?.[month] || 0, inr: Math.round((u.cost?.[month] || 0) * 100) / 100, lastAt: u.lastCostAt || null },
    };
  },

  async "users-csv"({ query, includeGuests }, admin) {
    const rows = (await allUserRows()).filter((r) => includeGuests || r.method !== "Guest");
    const matched = filterUsers(rows, query).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const pro = await proUids();
    const csv = toCsv(matched, [...USER_CSV_COLUMNS, { label: "Pro", value: (r) => (pro[r.uid] || []).join(" ") }]);
    await logAdmin(admin, "users-csv", null, { rows: matched.length });
    return { csv, filename: `ibuddie-users-${istDateKey()}.csv`, rows: matched.length };
  },
};
