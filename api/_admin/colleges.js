import { adminDb } from "../../lib/firebaseadmin.js";
import { COLLEGE_STATUSES, collegeStatus } from "../../lib/adminOps.js";
import { HttpError, countWhere, requireId, str } from "./shared.js";
import { logAdmin } from "./log.js";

// Colleges page: approve / suspend colleges, see their staff and students, and their support
// tickets (feedback with a collegeId). Firestore cost: listing = 1 read per college + 2 count
// queries each; opening one = its members + classes + tickets.

const members = (id) => adminDb.collection("memberships").where("collegeId", "==", id);

export const COLLEGE_ACTIONS = {
  async colleges() {
    const snap = await adminDb.collection("colleges").get();
    const rows = await Promise.all(snap.docs.map(async (d) => {
      const c = d.data();
      const [students, teachers, tickets] = await Promise.all([
        countWhere(members(d.id).where("role", "==", "student")).catch(() => null),
        countWhere(members(d.id).where("role", "in", ["teacher", "principal", "admin"])).catch(() => null),
        countWhere(adminDb.collection("feedback").where("collegeId", "==", d.id).where("status", "==", "open")).catch(() => null),
      ]);
      return {
        id: d.id, name: c.name || "", city: c.city || "", status: collegeStatus(c), createdAt: c.createdAt || null,
        statusNote: c.statusNote || "", students, teachers, openTickets: tickets,
      };
    }));
    const order = { pending: 0, suspended: 1, approved: 2 };
    rows.sort((a, b) => order[a.status] - order[b.status] || (b.createdAt || 0) - (a.createdAt || 0));
    return { colleges: rows };
  },

  async "college-detail"({ id }) {
    const cid = requireId(id);
    const ref = adminDb.collection("colleges").doc(cid);
    const [snap, memberSnap, classSnap, ticketSnap] = await Promise.all([
      ref.get(),
      members(cid).get(),
      ref.collection("classes").get(),
      adminDb.collection("feedback").where("collegeId", "==", cid).limit(50).get(),
    ]);
    if (!snap.exists) throw new HttpError(404, "That college no longer exists.");
    const c = snap.data();
    const classes = classSnap.docs.map((d) => ({ id: d.id, name: d.data().name, exam: d.data().exam, teacherName: d.data().teacherName || null, joinCode: d.data().joinCode }));
    const className = Object.fromEntries(classes.map((k) => [k.id, k.name]));
    const people = memberSnap.docs.map((d) => {
      const m = d.data();
      return { uid: d.id, name: m.name || "", email: m.email || "", role: m.role, className: className[m.classId] || null, rollNo: m.rollNo || "", joinedAt: m.joinedAt || null };
    }).sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
    return {
      college: { id: cid, name: c.name, city: c.city, status: collegeStatus(c), statusNote: c.statusNote || "", createdAt: c.createdAt || null, createdBy: c.createdBy || null, teacherCode: c.teacherCode || null },
      classes: classes.map((k) => ({ ...k, students: people.filter((p) => p.role === "student" && p.className === k.name).length })),
      staff: people.filter((p) => p.role !== "student"),
      students: people.filter((p) => p.role === "student"),
      tickets: ticketSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    };
  },

  async "college-status"({ id, status, note }, admin) {
    const cid = requireId(id);
    if (!COLLEGE_STATUSES.includes(status)) throw new HttpError(400, "status must be pending, approved or suspended");
    const ref = adminDb.collection("colleges").doc(cid);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, "That college no longer exists.");
    await ref.update({ status, statusNote: str(note, 300), statusAt: Date.now(), statusBy: admin.email || admin.uid });
    await logAdmin(admin, "college-status", cid, { status, name: snap.data().name });
    return { ok: true };
  },
};
