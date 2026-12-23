import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import { userRow, filterUsers } from "../../lib/admin.js";
import { grantPro, revokePro, toCsv, USER_CSV_COLUMNS, istDateKey } from "../../lib/adminOps.js";
import { HttpError, allUserRows, forgetUserRows, requireId } from "./shared.js";
import { logAdmin } from "./log.js";
import { PAID_PLAN_IDS, SUBSCRIPTION_KEYS } from "../../lib/plans.js";
import { recentQuestions, activityLabel, weakAreas, inactiveRows, LIMIT_LABELS } from "../../lib/activity.js";
import { monthKey } from "../../lib/usage.js";
import { funnel } from "../../lib/funnel.js";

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
    const [convs, act, usage, tests] = await Promise.all([
      adminDb.collection("users").doc(id).collection("conversations").orderBy("ts", "desc").limit(5).get(),
      adminDb.collection("activity").doc(id).get(),
      adminDb.collection("aiUsage").doc(id).get(),
      adminDb.collection("users").doc(id).collection("mockTestResults").orderBy("ts", "desc").limit(30).get(),
    ]);
    const u = usage.exists ? usage.data() : {};
    const month = monthKey();
    const events = (act.exists ? act.data().events || [] : []).slice().reverse()
      .map((e) => ({ at: e.at, label: activityLabel(e.what), limit: String(e.what).startsWith("limit_"), n: e.n || 1, inr: e.inr || 0 }));
    await logAdmin(admin, "user-activity", id);
    return {
      questions: recentQuestions(convs.docs.map((d) => d.data()), 5),
      weak: weakAreas(tests.docs.map((d) => d.data())),
      events,
      month: { calls: u.costCalls?.[month] || 0, inr: Math.round((u.cost?.[month] || 0) * 100) / 100, lastAt: u.lastCostAt || null },
    };
  },

  // Follow up → Inactive: signed-in students not seen for `days`+ days (up to 60), with their
  // plan and AI use from aiUsage. Only those who used the app (any AI call) unless all is set.
  async "follow-up-inactive"({ days = 7, all = false }) {
    const minDays = Math.min(Math.max(parseInt(days, 10) || 7, 3), 30);
    const rows = inactiveRows(await allUserRows(), { minDays, maxDays: 60 });
    const refs = rows.map((r) => adminDb.collection("aiUsage").doc(r.uid));
    const usage = new Map();
    for (let i = 0; i < refs.length; i += 300) {
      for (const snap of await adminDb.getAll(...refs.slice(i, i + 300))) if (snap.exists) usage.set(snap.id, snap.data());
    }
    const list = rows
      .map((r) => {
        const u = usage.get(r.uid);
        const calls = Object.values(u?.costCalls || {}).reduce((a, n) => a + (Number(n) || 0), 0);
        return { ...r, plan: u?.plan || null, aiCalls: calls, lastAiAt: u?.lastCostAt || null };
      })
      .filter((r) => all || r.aiCalls > 0);
    return { total: list.length, users: list.slice(0, 300), minDays };
  },

  // Follow up → Limits hit: students refused at a plan limit, most recent first.
  async "follow-up-limits"() {
    const snap = await adminDb.collection("limitHits").orderBy("lastAt", "desc").limit(200).get();
    const byUid = new Map((await allUserRows()).map((r) => [r.uid, r]));
    const usage = snap.empty ? [] : await adminDb.getAll(...snap.docs.map((d) => adminDb.collection("aiUsage").doc(d.id)));
    const plans = new Map(usage.filter((u) => u.exists).map((u) => [u.id, u.data().plan || null]));
    return {
      users: snap.docs.map((d) => {
        const h = d.data();
        const r = byUid.get(d.id) || { uid: d.id, name: "", email: "", phone: "", method: "Unknown" };
        const features = Object.entries(h.features || {}).sort((a, b) => b[1] - a[1]).map(([f, n]) => ({ label: LIMIT_LABELS[f] || f, n }));
        return { ...r, count: h.count || 0, lastAt: h.lastAt || null, features, plan: plans.get(d.id) || null };
      }),
    };
  },

  // Funnel for students who signed up in the last `days` days (0 = all time).
  async funnel({ days = 30 }) {
    const d = [0, 7, 30, 90].includes(Number(days)) ? Number(days) : 30;
    const now = Date.now();
    const rows = (await allUserRows()).filter((r) => r.method !== "Guest" && (!d || (r.createdAt || 0) >= now - d * 86400000));
    const docs = new Map(rows.map((r) => [r.uid, {}]));
    const read = async (collection, field, fieldMask) => {
      const refs = rows.map((r) => adminDb.collection(collection).doc(r.uid));
      for (let i = 0; i < refs.length; i += 300) {
        for (const snap of await adminDb.getAll(...refs.slice(i, i + 300), { fieldMask })) if (snap.exists) docs.get(snap.id)[field] = snap.data();
      }
    };
    await Promise.all([
      read("users", "user", ["subscriptions", "totalDoubtsAsked", "totalTestsCompleted"]),
      read("aiUsage", "usage", ["costCalls"]),
      read("trials", "trial", ["startedAt"]),
      read("seasonPasses", "season", ["paidAt"]),
    ]);
    return funnel(rows, docs, { now, days: d });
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
