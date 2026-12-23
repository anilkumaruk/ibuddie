import { adminDb, adminAuth } from "../../lib/firebaseadmin.js";
import {
  generateCode, normalizeCode, normalizePhone, normalizeEmail, inviteKey, MAX_ROSTER_ROWS,
  summarizeStudent, summarizeGroup,
} from "../../lib/collegeStats.js";
import { collegeStatus, collegeBlockReason } from "../../lib/adminOps.js";
import { isLead, STAFF_ROLES, teacherActivity } from "../../lib/collegeReport.js";
import {
  bankExamFor, dueFromDate, homeworkQuestion, questionsForStudent, scoreHomework, homeworkSummary, questionStats, homeworkState,
  HOMEWORK_COUNTS, MAX_HOMEWORK_QUESTIONS, MIN_HOMEWORK_QUESTIONS,
} from "../../lib/homework.js";
import { pickIds, bankChapters, findChapter, parseQuestionText, EXAM_SUBJECTS, STATUS } from "../../lib/bank.js";
import { bankStore } from "../../lib/bankR2.js";
import { redeemCode, releaseSeat, seatStatus } from "../../lib/licenseStore.js";
import {
  cleanFocusHours, scheduledWindow, checkAwayEvent, summarizeSession, cleanReason, istParts,
  SELF_MINUTES, MAX_EVENTS, REASON_MIN,
} from "../../lib/focus.js";

// College / teacher dashboards. One function with an `action` field (keeps the Vercel
// function count down). Roles live ONLY in server-written collections — never on
// users/{uid}, which the client writes freely and could use to self-promote:
//
//   colleges/{collegeId}                          { name, city, createdBy, createdAt, teacherCode, status }
//   colleges/{collegeId}/classes/{classId}        { name, exam, teacherUid, teacherName, joinCode, createdAt }
//   colleges/{collegeId}/announcements/{id}       { classId|null, title, body, authorUid, authorName, ts }
//   colleges/{collegeId}/homework/{id}            homework / class tests (lib/homework.js), + submissions/{uid}
//   memberships/{uid}                             { collegeId, role: "admin"|"principal"|"teacher"|"student", classId, name, rollNo, email, joinedAt }
//   joinCodes/{CODE}                              { collegeId, role: "teacher"|"student", classId }
//   invites/{"phone:+91…"|"email:…"}              { collegeId, classId, name, rollNo, phone, email, invitedBy, createdAt }
//   focusSessions/{id}                            focus-mode sessions of class students (lib/focus.js)
//
// Staff use the separate portal at /staff/; students use "My College" in the main app.
// Staff roles: the admin owns the college (plan, teacher code, deleting classes, staff roles);
// a principal sees and runs the whole college; a teacher sees only their own classes.
// Invites are pending until the student accepts them, so a teacher can't see anyone's
// progress just by typing in their phone number.
//
// Firestore security rules should deny all client access to these collections.
//
// Approval: a new college starts "pending" until the iBuddie team approves it in the admin
// panel. While pending, staff can set up classes but nobody can join or accept invites;
// "suspended" also blocks staff changes. Colleges from before approvals have no status and
// count as approved (lib/adminOps.js collegeStatus).

const EXAMS = ["NEET", "JEE", "KCET", "PUC"];
const MOCK_RESULTS_PER_STUDENT = 10; // ~1 + 10 reads per student per dashboard load — keep this small, it multiplies by class size
const READ_CONCURRENCY = 25;
const ANNOUNCEMENTS_SHOWN = 30;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function cleanText(value, max = 80) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

async function getCaller(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in again.");
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (decoded.firebase?.sign_in_provider === "anonymous") {
      throw new HttpError(403, "Sign in with Google, mobile number or email to use college features.");
    }
    return {
      uid: decoded.uid,
      name: cleanText(decoded.name || decoded.email || decoded.phone_number || "Member", 60),
      email: decoded.email || null,
      phone: decoded.phone_number || null,
      // Only a verified email may claim an email invite — anyone can sign up with an
      // unverified address and would otherwise grab someone else's seat.
      verifiedEmail: decoded.email_verified && decoded.email ? decoded.email.toLowerCase() : null,
    };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(401, "Your session expired. Please sign in again.");
  }
}

function callerInviteKeys(caller) {
  const keys = [];
  if (caller.phone) keys.push(inviteKey({ phone: caller.phone }));
  if (caller.verifiedEmail) keys.push(inviteKey({ email: caller.verifiedEmail }));
  return keys;
}

async function getMembership(uid) {
  const snap = await adminDb.collection("memberships").doc(uid).get();
  return snap.exists ? snap.data() : null;
}

function requireRole(membership, ...roles) {
  if (!membership || !roles.includes(membership.role)) throw new HttpError(403, "You don't have access to this.");
}

const requireStaff = (membership) => requireRole(membership, ...STAFF_ROLES);
function requireLead(membership) {
  if (!membership || !isLead(membership.role)) throw new HttpError(403, "Only the principal or college admin can do this.");
}

// Reserves a join code that isn't already in use, inside the given transaction.
async function reserveCode(tx, payload) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = generateCode(6);
    const ref = adminDb.collection("joinCodes").doc(code);
    const existing = await tx.get(ref);
    if (!existing.exists) {
      tx.set(ref, { ...payload, createdAt: Date.now() });
      return code;
    }
  }
  throw new HttpError(500, "Couldn't generate a join code. Please try again.");
}

function collegeRef(collegeId) {
  return adminDb.collection("colleges").doc(collegeId);
}

async function getClassOrThrow(collegeId, classId) {
  if (!classId) throw new HttpError(400, "Missing class.");
  const ref = collegeRef(collegeId).collection("classes").doc(String(classId));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, "That class no longer exists.");
  return { ref, data: snap.data() };
}

// Teachers may only act on classes they teach; the admin and principal on any class in their college.
async function getManagedClass(caller, membership, classId) {
  const cls = await getClassOrThrow(membership.collegeId, classId);
  if (membership.role === "teacher" && cls.data.teacherUid !== caller.uid) throw new HttpError(403, "You can only manage your own classes.");
  return cls;
}

async function inBatches(items, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += READ_CONCURRENCY) {
    out.push(...(await Promise.all(items.slice(i, i + READ_CONCURRENCY).map((item, j) => fn(item, i + j)))));
  }
  return out;
}

// When each account last opened the app: { uid: ms }. Firebase Auth refreshes the sign-in
// token about hourly while the app is open, so this catches students who only read or watch.
async function lastSeenByUid(uids) {
  const out = {};
  const chunks = [];
  for (let i = 0; i < uids.length; i += 100) chunks.push(uids.slice(i, i + 100));
  await Promise.all(chunks.map(async (chunk) => {
    try {
      const { users } = await adminAuth.getUsers(chunk.map((uid) => ({ uid })));
      for (const u of users) {
        const t = Date.parse(u.metadata?.lastRefreshTime || u.metadata?.lastSignInTime || "");
        if (Number.isFinite(t)) out[u.uid] = t;
      }
    } catch (e) {
      console.warn("college lastSeen lookup failed:", e.message); // the dashboard still works without it
    }
  }));
  return out;
}

async function loadStudentSummaries(members) {
  if (members.length === 0) return [];
  const now = Date.now();
  const [userSnaps, lastSeen] = await Promise.all([
    adminDb.getAll(...members.map((m) => adminDb.collection("users").doc(m.uid))),
    lastSeenByUid(members.map((m) => m.uid)),
  ]);
  return inBatches(members, async (m, i) => {
    const resultsSnap = await adminDb
      .collection("users").doc(m.uid).collection("mockTestResults")
      .orderBy("ts", "desc").limit(MOCK_RESULTS_PER_STUDENT).get();
    return summarizeStudent(m, userSnaps[i].data(), resultsSnap.docs.map((d) => d.data()), now, lastSeen[m.uid]);
  });
}

async function listCollegeMembers(collegeId) {
  const snap = await adminDb.collection("memberships").where("collegeId", "==", collegeId).get();
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

async function listClasses(collegeId) {
  const snap = await collegeRef(collegeId).collection("classes").orderBy("createdAt", "asc").get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function listInvites(collegeId) {
  const snap = await adminDb.collection("invites").where("collegeId", "==", collegeId).get();
  return snap.docs.map((d) => ({ key: d.id, ...d.data() }));
}

async function listAnnouncements(collegeId) {
  const snap = await collegeRef(collegeId).collection("announcements").orderBy("ts", "desc").limit(100).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Pending invites addressed to the caller's phone / verified email, with names to show.
async function invitesForCaller(caller) {
  const keys = callerInviteKeys(caller);
  if (keys.length === 0) return [];
  const snaps = await adminDb.getAll(...keys.map((k) => adminDb.collection("invites").doc(k)));
  const invites = snaps.filter((s) => s.exists).map((s) => ({ key: s.id, ...s.data() }));
  return Promise.all(invites.map(async (inv) => {
    const [college, cls] = await Promise.all([
      collegeRef(inv.collegeId).get(),
      collegeRef(inv.collegeId).collection("classes").doc(inv.classId).get(),
    ]);
    return {
      key: inv.key, collegeName: college.data()?.name || "A college", city: college.data()?.city || "",
      className: cls.data()?.name || "", teacherName: cls.data()?.teacherName || null, invitedByName: inv.invitedByName || null,
    };
  }));
}

// ---- membership ------------------------------------------------------------

async function me(caller) {
  const membership = await getMembership(caller.uid);
  if (!membership) return { membership: null, invites: (await invitesForCaller(caller)).length };
  const college = await collegeRef(membership.collegeId).get();
  return { membership: { role: membership.role, collegeId: membership.collegeId, collegeName: college.data()?.name || "" }, invites: 0 };
}

async function createCollege(caller, body) {
  const name = cleanText(body.name);
  const city = cleanText(body.city, 60);
  if (name.length < 3) throw new HttpError(400, "Please enter the college's full name.");

  return adminDb.runTransaction(async (tx) => {
    const memberRef = adminDb.collection("memberships").doc(caller.uid);
    if ((await tx.get(memberRef)).exists) throw new HttpError(409, "This account already belongs to a college. Use a different account to register a new one.");

    const ref = adminDb.collection("colleges").doc();
    const teacherCode = await reserveCode(tx, { collegeId: ref.id, role: "teacher", classId: null });
    tx.set(ref, { name, city, createdBy: caller.uid, createdAt: Date.now(), teacherCode, status: "pending" });
    tx.set(memberRef, { collegeId: ref.id, role: "admin", classId: null, name: caller.name, email: caller.email, joinedAt: Date.now() });
    return { collegeId: ref.id, status: "pending" };
  });
}

// body.portal: "staff" (accepts teacher codes) | anything else (student app — class codes).
async function join(caller, body) {
  const code = normalizeCode(body.code);
  if (code.length < 4) throw new HttpError(400, "Please enter the code your college or teacher gave you.");
  const staffPortal = body.portal === "staff";
  const ownInviteRefs = callerInviteKeys(caller).map((k) => adminDb.collection("invites").doc(k));

  return adminDb.runTransaction(async (tx) => {
    const codeSnap = await tx.get(adminDb.collection("joinCodes").doc(code));
    if (!codeSnap.exists) throw new HttpError(404, "That code doesn't match any college or class. Check it and try again.");
    const target = codeSnap.data();
    if (staffPortal && target.role !== "teacher") throw new HttpError(400, "That's a class code for students. Teachers need the teacher code from their college admin.");
    if (!staffPortal && target.role === "teacher") throw new HttpError(400, "That's a teacher code. Teachers sign in at the iBuddie staff portal (/staff).");

    const blocked = collegeBlockReason((await tx.get(collegeRef(target.collegeId))).data());
    if (blocked) throw new HttpError(403, blocked);

    const memberRef = adminDb.collection("memberships").doc(caller.uid);
    const existing = (await tx.get(memberRef)).data();
    const inviteSnaps = ownInviteRefs.length ? await tx.getAll(...ownInviteRefs) : [];
    if (existing && existing.collegeId !== target.collegeId) throw new HttpError(409, "This account already belongs to another college. Leave it first.");
    if (existing?.role === "admin") throw new HttpError(409, "You're this college's admin already.");
    if (existing && existing.role !== "student") throw new HttpError(409, staffPortal ? "You're already on the staff here." : "Staff accounts can't join a class as a student.");

    const base = { collegeId: target.collegeId, name: existing?.name || caller.name, email: caller.email, joinedAt: existing?.joinedAt || Date.now() };
    if (target.role === "teacher") {
      if (existing) throw new HttpError(409, "This account is a student account. Use a separate account for teaching.");
      tx.set(memberRef, { ...base, role: "teacher", classId: null, rollNo: "" });
    } else {
      tx.set(memberRef, { ...base, role: "student", classId: target.classId, rollNo: existing?.rollNo || "" });
      // Joining by code supersedes any invite the student had from this college.
      for (const s of inviteSnaps) if (s.exists && s.data().collegeId === target.collegeId) tx.delete(s.ref);
    }
    return { role: target.role };
  });
}

async function respondInvite(caller, body, accept) {
  const key = String(body.key || "");
  if (!callerInviteKeys(caller).includes(key)) throw new HttpError(403, "That invite isn't for this account.");
  const inviteRef = adminDb.collection("invites").doc(key);

  return adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(inviteRef);
    if (!snap.exists) throw new HttpError(404, "That invite was withdrawn.");
    const inv = snap.data();
    const memberRef = adminDb.collection("memberships").doc(caller.uid);
    const existing = await tx.get(memberRef);
    const college = accept ? (await tx.get(collegeRef(inv.collegeId))).data() : null;
    if (accept) {
      const blocked = collegeBlockReason(college);
      if (blocked) throw new HttpError(403, blocked);
      if (existing.exists) throw new HttpError(409, "This account already belongs to a college. Leave it first.");
      tx.set(memberRef, {
        collegeId: inv.collegeId, role: "student", classId: inv.classId, name: inv.name || caller.name,
        rollNo: inv.rollNo || "", email: caller.email, joinedAt: Date.now(),
      });
    }
    tx.delete(inviteRef);
    return { ok: true };
  });
}

async function leave(caller, membership) {
  requireRole(membership, "principal", "teacher", "student");
  const batch = adminDb.batch();
  batch.delete(adminDb.collection("memberships").doc(caller.uid));
  if (membership.role !== "student") {
    // Unassign them from their classes so the admin can hand those classes to someone else.
    for (const c of await listClasses(membership.collegeId)) {
      if (c.teacherUid === caller.uid) {
        batch.update(collegeRef(membership.collegeId).collection("classes").doc(c.id), { teacherUid: null, teacherName: null });
      }
    }
  }
  await batch.commit();
  return { ok: true };
}

// ---- classes ---------------------------------------------------------------

async function resolveTeacher(collegeId, teacherUid) {
  if (!teacherUid) return { teacherUid: null, teacherName: null };
  const m = await getMembership(teacherUid);
  if (!m || m.collegeId !== collegeId || !STAFF_ROLES.includes(m.role)) throw new HttpError(400, "That teacher isn't part of your college.");
  return { teacherUid, teacherName: m.name };
}

async function createClass(caller, membership, body) {
  requireStaff(membership);
  const name = cleanText(body.name, 60);
  const exam = EXAMS.includes(body.exam) ? body.exam : "NEET";
  if (name.length < 2) throw new HttpError(400, "Give the class a name, e.g. \"2nd PUC – Section A\".");

  // Teachers always own the classes they create; the admin / principal may assign anyone (or nobody yet).
  const teacher = membership.role === "teacher"
    ? { teacherUid: caller.uid, teacherName: membership.name }
    : await resolveTeacher(membership.collegeId, body.teacherUid);

  return adminDb.runTransaction(async (tx) => {
    const classRef = collegeRef(membership.collegeId).collection("classes").doc();
    const joinCode = await reserveCode(tx, { collegeId: membership.collegeId, role: "student", classId: classRef.id });
    tx.set(classRef, { name, exam, ...teacher, joinCode, createdAt: Date.now() });
    return { classId: classRef.id, joinCode };
  });
}

async function updateClass(caller, membership, body) {
  requireStaff(membership);
  const { ref } = await getManagedClass(caller, membership, body.classId);

  const update = {};
  if (body.name !== undefined) {
    const name = cleanText(body.name, 60);
    if (name.length < 2) throw new HttpError(400, "Class name is too short.");
    update.name = name;
  }
  if (body.exam !== undefined && EXAMS.includes(body.exam)) update.exam = body.exam;
  if (body.focusHours !== undefined) {
    try {
      update.focusHours = cleanFocusHours(body.focusHours);
    } catch (e) {
      throw new HttpError(400, e.message);
    }
  }
  if (body.teacherUid !== undefined) {
    requireLead(membership);
    Object.assign(update, await resolveTeacher(membership.collegeId, body.teacherUid));
  }
  await ref.update(update);
  return { ok: true };
}

async function deleteClass(caller, membership, body) {
  requireRole(membership, "admin");
  const { ref, data } = await getClassOrThrow(membership.collegeId, body.classId);
  const batch = adminDb.batch();
  batch.delete(ref);
  if (data.joinCode) batch.delete(adminDb.collection("joinCodes").doc(data.joinCode));
  // Students stay in the college but drop out of the deleted class; pending invites to it are withdrawn.
  for (const m of await listCollegeMembers(membership.collegeId)) {
    if (m.role === "student" && m.classId === ref.id) batch.update(adminDb.collection("memberships").doc(m.uid), { classId: null });
  }
  for (const inv of await listInvites(membership.collegeId)) {
    if (inv.classId === ref.id) batch.delete(adminDb.collection("invites").doc(inv.key));
  }
  await batch.commit();
  return { ok: true };
}

async function regenerateCode(caller, membership, body) {
  requireStaff(membership);

  if (body.target === "teacher") {
    requireRole(membership, "admin");
    const ref = collegeRef(membership.collegeId);
    return adminDb.runTransaction(async (tx) => {
      const old = (await tx.get(ref)).data()?.teacherCode;
      const code = await reserveCode(tx, { collegeId: membership.collegeId, role: "teacher", classId: null });
      if (old) tx.delete(adminDb.collection("joinCodes").doc(old));
      tx.update(ref, { teacherCode: code });
      return { code };
    });
  }

  const { ref, data } = await getManagedClass(caller, membership, body.target);
  return adminDb.runTransaction(async (tx) => {
    const code = await reserveCode(tx, { collegeId: membership.collegeId, role: "student", classId: ref.id });
    if (data.joinCode) tx.delete(adminDb.collection("joinCodes").doc(data.joinCode));
    tx.update(ref, { joinCode: code });
    return { code };
  });
}

// ---- students --------------------------------------------------------------

// rows: [{ name, phone?, email?, rollNo? }] — re-validated here; the client's parse is only a preview.
async function addStudents(caller, membership, body) {
  requireStaff(membership);
  const { data: cls, ref: classRef } = await getManagedClass(caller, membership, body.classId);
  const rows = Array.isArray(body.rows) ? body.rows.slice(0, MAX_ROSTER_ROWS) : [];
  if (rows.length === 0) throw new HttpError(400, "Add at least one student with a mobile number or email.");

  const skipped = [];
  const clean = [];
  const seen = new Set();
  for (const r of rows) {
    const phone = normalizePhone(r.phone);
    const email = phone ? null : normalizeEmail(r.email);
    const contact = phone || email || String(r.phone || r.email || "");
    const name = cleanText(r.name, 60) || "Student";
    if (!phone && !email) { skipped.push({ name, contact, reason: "No valid mobile number or email" }); continue; }
    const key = inviteKey({ phone, email });
    if (seen.has(key)) { skipped.push({ name, contact, reason: "Listed twice" }); continue; }
    seen.add(key);
    clean.push({ key, name, phone, email, rollNo: cleanText(r.rollNo, 20), contact });
  }

  // Students who already have an iBuddie account may already be in a college.
  const lookup = clean.map((r) => (r.phone ? { phoneNumber: r.phone } : { email: r.email }));
  const found = new Map();
  for (let i = 0; i < lookup.length; i += 100) {
    const { users } = await adminAuth.getUsers(lookup.slice(i, i + 100));
    for (const u of users) {
      if (u.phoneNumber) found.set(inviteKey({ phone: u.phoneNumber }), u.uid);
      if (u.email) found.set(inviteKey({ email: u.email.toLowerCase() }), u.uid);
    }
  }
  const uids = [...new Set(clean.map((r) => found.get(r.key)).filter(Boolean))];
  const memberSnaps = uids.length ? await adminDb.getAll(...uids.map((u) => adminDb.collection("memberships").doc(u))) : [];
  const memberByUid = new Map(memberSnaps.map((s) => [s.id, s.exists ? s.data() : null]));
  const inviteSnaps = clean.length ? await adminDb.getAll(...clean.map((r) => adminDb.collection("invites").doc(r.key))) : [];

  const batch = adminDb.batch();
  let invited = 0;
  let updated = 0;
  clean.forEach((r, i) => {
    const m = memberByUid.get(found.get(r.key));
    if (m) {
      const reason = m.collegeId !== membership.collegeId ? "Already belongs to another college"
        : m.role !== "student" ? "This is a staff account"
        : m.classId === classRef.id ? "Already in this class" : "Already in your college — use Move to change class";
      skipped.push({ name: r.name, contact: r.contact, reason });
      return;
    }
    const pending = inviteSnaps[i].exists ? inviteSnaps[i].data() : null;
    if (pending && pending.collegeId !== membership.collegeId) {
      skipped.push({ name: r.name, contact: r.contact, reason: "Has a pending invite from another college" });
      return;
    }
    batch.set(adminDb.collection("invites").doc(r.key), {
      collegeId: membership.collegeId, classId: classRef.id, name: r.name, rollNo: r.rollNo, phone: r.phone, email: r.email,
      invitedBy: caller.uid, invitedByName: membership.name, createdAt: pending?.createdAt || Date.now(),
    });
    if (pending) updated++;
    else invited++;
  });
  await batch.commit();
  return { invited, updated, skipped, className: cls.name };
}

async function cancelInvite(caller, membership, body) {
  requireStaff(membership);
  const ref = adminDb.collection("invites").doc(String(body.key || ""));
  const snap = await ref.get();
  if (!snap.exists || snap.data().collegeId !== membership.collegeId) throw new HttpError(404, "That invite no longer exists.");
  await getManagedClass(caller, membership, snap.data().classId);
  await ref.delete();
  return { ok: true };
}

async function getManagedStudent(caller, membership, uid) {
  const target = await getMembership(String(uid || ""));
  if (!target || target.collegeId !== membership.collegeId || target.role !== "student") throw new HttpError(404, "That student isn't in your college.");
  if (membership.role === "teacher") {
    if (!target.classId) throw new HttpError(403, "That student isn't in one of your classes.");
    await getManagedClass(caller, membership, target.classId);
  }
  return target;
}

async function updateStudent(caller, membership, body) {
  requireStaff(membership);
  await getManagedStudent(caller, membership, body.uid);

  const update = {};
  if (body.name !== undefined) {
    const name = cleanText(body.name, 60);
    if (name.length < 2) throw new HttpError(400, "Name is too short.");
    update.name = name;
  }
  if (body.rollNo !== undefined) update.rollNo = cleanText(body.rollNo, 20);
  if (body.classId !== undefined) {
    // Teachers can move students only between classes they teach.
    await getManagedClass(caller, membership, body.classId);
    update.classId = String(body.classId);
  }
  await adminDb.collection("memberships").doc(String(body.uid)).update(update);
  return { ok: true };
}

async function removeMember(caller, membership, body) {
  requireStaff(membership);
  const uid = String(body.uid || "");
  if (!uid || uid === caller.uid) throw new HttpError(400, "You can't remove yourself here.");
  const target = await getMembership(uid);
  if (!target || target.collegeId !== membership.collegeId) throw new HttpError(404, "That person isn't in your college.");
  if (target.role === "admin") throw new HttpError(403, "The college admin can't be removed.");
  if (target.role !== "student") requireRole(membership, "admin"); // staff changes are the admin's
  else await getManagedStudent(caller, membership, uid);

  if (target.role !== "student") await leave({ uid }, target);
  else await adminDb.collection("memberships").doc(uid).delete();
  return { ok: true };
}

// Several students at once from the Students list: move them to a class or remove them.
// body: { uids: [...], op: "move" | "remove", classId (for move) }
const MAX_BULK = 200;
async function bulkStudents(caller, membership, body) {
  requireStaff(membership);
  const uids = [...new Set((Array.isArray(body.uids) ? body.uids : []).map(String).filter(Boolean))];
  if (uids.length === 0) throw new HttpError(400, "Select at least one student.");
  if (uids.length > MAX_BULK) throw new HttpError(400, `Select at most ${MAX_BULK} students at a time.`);
  const op = body.op === "move" ? "move" : body.op === "remove" ? "remove" : null;
  if (!op) throw new HttpError(400, "Unknown change.");

  const target = op === "move" ? await getManagedClass(caller, membership, body.classId) : null;
  const [snaps, classes] = await Promise.all([
    adminDb.getAll(...uids.map((u) => adminDb.collection("memberships").doc(u))),
    membership.role === "teacher" ? listClasses(membership.collegeId) : Promise.resolve(null),
  ]);
  const own = classes ? new Set(classes.filter((c) => c.teacherUid === caller.uid).map((c) => c.id)) : null;

  const batch = adminDb.batch();
  let done = 0;
  let skipped = 0;
  for (const snap of snaps) {
    const m = snap.exists ? snap.data() : null;
    const allowed = m && m.collegeId === membership.collegeId && m.role === "student" && (!own || own.has(m.classId));
    if (!allowed) { skipped++; continue; }
    if (op === "move") {
      if (m.classId === target.ref.id) continue;
      batch.update(snap.ref, { classId: target.ref.id });
    } else batch.delete(snap.ref);
    done++;
  }
  if (done) await batch.commit();
  return { done, skipped };
}

// ---- teachers --------------------------------------------------------------

// Creates the teacher's sign-in account if needed. The admin's browser then sends Firebase's
// password-reset email so the teacher sets their own password — the admin never handles it.
// body.role: "teacher" (default) | "principal" (admin only).
async function addTeacher(caller, membership, body) {
  requireLead(membership);
  const role = body.role === "principal" ? "principal" : "teacher";
  if (role === "principal") requireRole(membership, "admin");
  const email = normalizeEmail(body.email);
  if (!email) throw new HttpError(400, "Enter the teacher's email address.");
  const name = cleanText(body.name, 60);
  if (name.length < 2) throw new HttpError(400, "Enter the teacher's name.");

  let user;
  let created = false;
  try {
    user = await adminAuth.getUserByEmail(email);
  } catch (e) {
    if (e.code !== "auth/user-not-found") throw e;
    user = await adminAuth.createUser({ email, displayName: name });
    created = true;
  }

  const memberRef = adminDb.collection("memberships").doc(user.uid);
  await adminDb.runTransaction(async (tx) => {
    const existing = (await tx.get(memberRef)).data();
    if (existing?.collegeId === membership.collegeId) {
      throw new HttpError(409, existing.role === "student" ? "That email belongs to a student in your college." : "That person is already on your staff.");
    }
    if (existing) throw new HttpError(409, "That email already belongs to another college.");
    tx.set(memberRef, { collegeId: membership.collegeId, role, classId: null, name, rollNo: "", email, joinedAt: Date.now(), addedBy: caller.uid });
  });
  return { uid: user.uid, email, created, role };
}

// Admin only: make a teacher the principal, or back.
async function setRole(caller, membership, body) {
  requireRole(membership, "admin");
  const uid = String(body.uid || "");
  const role = body.role === "principal" ? "principal" : body.role === "teacher" ? "teacher" : null;
  if (!uid || uid.includes("/")) throw new HttpError(400, "Pick a staff member.");
  if (!role) throw new HttpError(400, "Pick Teacher or Principal.");
  const ref = adminDb.collection("memberships").doc(uid);
  const snap = await ref.get();
  const target = snap.exists ? snap.data() : null;
  if (!target || target.collegeId !== membership.collegeId || !["teacher", "principal"].includes(target.role)) {
    throw new HttpError(404, "That person isn't a teacher or principal in your college.");
  }
  if (target.role !== role) await ref.update({ role });
  return { ok: true, role };
}

// ---- announcements ---------------------------------------------------------

async function postAnnouncement(caller, membership, body) {
  requireStaff(membership);
  const title = cleanText(body.title, 100);
  const text = String(body.body || "").trim().slice(0, 2000);
  if (title.length < 2) throw new HttpError(400, "Add a short title.");
  const classId = body.classId ? String(body.classId) : null;
  if (classId) await getManagedClass(caller, membership, classId);
  else requireLead(membership); // college-wide notices: principal / admin only

  const ref = await collegeRef(membership.collegeId).collection("announcements").add({
    classId, title, body: text, authorUid: caller.uid, authorName: membership.name, ts: Date.now(),
  });
  return { id: ref.id };
}

async function deleteAnnouncement(caller, membership, body) {
  requireStaff(membership);
  const ref = collegeRef(membership.collegeId).collection("announcements").doc(String(body.id || ""));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, "That announcement was already removed.");
  if (!isLead(membership.role) && snap.data().authorUid !== caller.uid) throw new HttpError(403, "You can only remove your own announcements.");
  await ref.delete();
  return { ok: true };
}

// ---- homework / class tests ---------------------------------------------------
// Questions come from the checked question bank (no AI cost) or are typed by the teacher.

const homeworkCol = (collegeId) => collegeRef(collegeId).collection("homework");
const HOMEWORK_SHOWN = 60;
// List views read these fields only — never the questions (up to 30 per homework).
const HOMEWORK_LIST_FIELDS = ["classId", "title", "subject", "chapter", "count", "dueAt", "createdBy", "createdByName", "createdAt", "submittedCount", "scoreSum", "totalSum"];

async function listHomework(collegeId) {
  const snap = await homeworkCol(collegeId).select(...HOMEWORK_LIST_FIELDS).orderBy("createdAt", "desc").limit(150).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function getHomeworkOrThrow(collegeId, id) {
  const clean = String(id || "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(clean)) throw new HttpError(404, "That homework was deleted.");
  const ref = homeworkCol(collegeId).doc(clean);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, "That homework was deleted.");
  return { ref, data: snap.data() };
}

// Verified bank questions for a class's exam / subject (and chapter, if picked).
async function bankHomeworkQuestions(exam, subject, chapter, count) {
  const ch = chapter ? findChapter(subject, chapter) : null;
  if (chapter && !ch) throw new HttpError(400, "That chapter isn't in the syllabus.");
  const idx = await bankStore.getIndex(exam, subject).catch(() => null);
  if (!idx) return [];
  const { ids } = pickIds(idx, { chKey: ch?.chKey, count: count * 2 });
  if (!ids.length) return [];
  const docs = await bankStore.getQuestions(exam, subject, ids, idx).catch(() => []);
  return docs.filter((d) => d.status === STATUS.VERIFIED).map(homeworkQuestion).filter(Boolean).slice(0, count);
}

// Chapters a teacher can pick for a class (the class's exam), by subject.
async function homeworkOptions(caller, membership, body) {
  requireStaff(membership);
  const { data: cls } = await getManagedClass(caller, membership, body.classId);
  const exam = bankExamFor(cls.exam);
  const subjects = EXAM_SUBJECTS[exam] || [];
  return {
    exam, counts: HOMEWORK_COUNTS,
    subjects: subjects.map((subject) => ({
      subject,
      chapters: bankChapters({ exam, subject }).map((c) => ({ chapter: c.chapter, puc: c.puc })),
    })),
  };
}

// body: { classId, title, subject, chapter?, count, due: "YYYY-MM-DD", source: "bank"|"own", text? }
async function createHomework(caller, membership, body) {
  requireStaff(membership);
  const { ref: classRef, data: cls } = await getManagedClass(caller, membership, body.classId);
  const exam = bankExamFor(cls.exam);
  const subject = String(body.subject || "");
  if (!(EXAM_SUBJECTS[exam] || []).includes(subject)) throw new HttpError(400, "Pick a subject.");
  const chapter = cleanText(body.chapter, 120);
  let dueAt;
  try {
    dueAt = dueFromDate(body.due);
  } catch (e) {
    throw new HttpError(400, e.message);
  }

  let questions;
  if (body.source === "own") {
    const { questions: parsed, errors } = parseQuestionText(String(body.text || "").slice(0, 60000));
    if (errors.length) throw new HttpError(400, `Fix these first: ${errors.slice(0, 3).join(" · ")}`);
    questions = parsed.map(homeworkQuestion).filter(Boolean).slice(0, MAX_HOMEWORK_QUESTIONS);
    if (questions.length === 0) throw new HttpError(400, "Type at least one question in the format shown.");
  } else {
    const count = HOMEWORK_COUNTS.includes(Number(body.count)) ? Number(body.count) : 10;
    questions = await bankHomeworkQuestions(exam, subject, chapter, count);
    if (questions.length < MIN_HOMEWORK_QUESTIONS) {
      throw new HttpError(400, chapter
        ? "Not enough checked questions for this chapter yet. Pick another chapter, choose All chapters, or type your own questions."
        : "Not enough checked questions for this subject yet. Type your own questions instead.");
    }
  }

  const title = cleanText(body.title, 100) || `${subject}${chapter ? ` – ${chapter}` : ""}`;
  const ref = await homeworkCol(membership.collegeId).add({
    classId: classRef.id, title, subject, chapter, questions, count: questions.length, dueAt,
    createdBy: caller.uid, createdByName: membership.name || caller.name, createdAt: Date.now(),
    submittedCount: 0, scoreSum: 0, totalSum: 0,
  });
  return { id: ref.id, count: questions.length };
}

// Staff: the questions with answers, who submitted and how each question went.
async function homeworkDetail(caller, membership, body) {
  requireStaff(membership);
  const { ref, data } = await getHomeworkOrThrow(membership.collegeId, body.id);
  const { data: cls } = await getManagedClass(caller, membership, data.classId);
  const [subsSnap, membersSnap] = await Promise.all([
    ref.collection("submissions").get(),
    adminDb.collection("memberships").where("collegeId", "==", membership.collegeId).where("classId", "==", data.classId).get(),
  ]);
  const subs = subsSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));
  const byUid = new Map(subs.map((x) => [x.uid, x]));
  const students = membersSnap.docs
    .map((d) => ({ uid: d.id, ...d.data() }))
    .filter((m) => m.role === "student")
    .map((m) => {
      const sub = byUid.get(m.uid);
      return { uid: m.uid, name: m.name || "Student", rollNo: m.rollNo || "", score: sub?.score ?? null, total: sub?.total ?? null, submittedAt: sub?.submittedAt || null, late: Boolean(sub?.late) };
    })
    .sort((a, b) => String(a.rollNo || a.name).localeCompare(String(b.rollNo || b.name), undefined, { numeric: true }));
  return {
    homework: { ...homeworkSummary(ref.id, data, students.length), className: cls.name, questions: data.questions },
    students,
    questionStats: questionStats(data.questions, subs),
  };
}

async function deleteHomework(caller, membership, body) {
  requireStaff(membership);
  const { ref, data } = await getHomeworkOrThrow(membership.collegeId, body.id);
  await getManagedClass(caller, membership, data.classId); // teachers: own classes only
  const subs = await ref.collection("submissions").get();
  for (let i = 0; i < subs.docs.length; i += 400) {
    const chunk = adminDb.batch();
    subs.docs.slice(i, i + 400).forEach((d) => chunk.delete(d.ref));
    await chunk.commit();
  }
  await ref.delete();
  return { ok: true };
}

// Student: one homework. Before submitting: questions only. After: answers and their score.
async function homeworkGet(caller, membership, body) {
  requireRole(membership, "student");
  const { ref, data } = await getHomeworkOrThrow(membership.collegeId, body.id);
  if (data.classId !== membership.classId) throw new HttpError(403, "This homework is for another class.");
  const sub = await ref.collection("submissions").doc(caller.uid).get();
  const base = { id: ref.id, title: data.title, subject: data.subject, chapter: data.chapter, dueAt: data.dueAt, createdByName: data.createdByName };
  if (!sub.exists) return { homework: { ...base, questions: questionsForStudent(data.questions) }, submission: null };
  return { homework: { ...base, questions: data.questions }, submission: sub.data() };
}

async function submitHomework(caller, membership, body) {
  requireRole(membership, "student");
  const { ref } = await getHomeworkOrThrow(membership.collegeId, body.id);
  const subRef = ref.collection("submissions").doc(caller.uid);
  return adminDb.runTransaction(async (tx) => {
    const [snap, existing] = await Promise.all([tx.get(ref), tx.get(subRef)]);
    if (!snap.exists) throw new HttpError(404, "That homework was deleted.");
    const h = snap.data();
    if (h.classId !== membership.classId) throw new HttpError(403, "This homework is for another class.");
    if (existing.exists) return { submission: existing.data(), questions: h.questions, already: true };
    const now = Date.now();
    const { answers, score, total } = scoreHomework(h.questions, body.answers);
    const submission = { name: membership.name || caller.name, rollNo: membership.rollNo || "", answers, score, total, submittedAt: now, late: now > h.dueAt };
    tx.set(subRef, submission);
    tx.update(ref, { submittedCount: (h.submittedCount || 0) + 1, scoreSum: (h.scoreSum || 0) + score, totalSum: (h.totalSum || 0) + total });
    return { submission, questions: h.questions, already: false };
  });
}

// The student's homework list (no questions), newest first, with their own result.
async function studentHomework(caller, membership) {
  if (!membership.classId) return [];
  const snap = await homeworkCol(membership.collegeId).where("classId", "==", membership.classId).select(...HOMEWORK_LIST_FIELDS).limit(100).get();
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.createdAt - a.createdAt).slice(0, 30);
  if (list.length === 0) return [];
  const subs = await adminDb.getAll(...list.map((h) => homeworkCol(membership.collegeId).doc(h.id).collection("submissions").doc(caller.uid)));
  const now = Date.now();
  return list.map((h, i) => {
    const sub = subs[i].exists ? subs[i].data() : null;
    return {
      id: h.id, title: h.title, subject: h.subject || "", chapter: h.chapter || "", count: h.count || 0,
      dueAt: h.dueAt, createdByName: h.createdByName || "", createdAt: h.createdAt,
      state: homeworkState(h, sub, now), score: sub?.score ?? null, total: sub?.total ?? null,
    };
  });
}

// ---- dashboard -------------------------------------------------------------

async function dashboard(caller, membership) {
  if (!membership) return { role: null, invites: await invitesForCaller(caller) };
  const lead = isLead(membership.role);
  const [collegeSnap, classes, members, announcements, homework] = await Promise.all([
    collegeRef(membership.collegeId).get(),
    listClasses(membership.collegeId),
    membership.role === "student" ? Promise.resolve([]) : listCollegeMembers(membership.collegeId),
    listAnnouncements(membership.collegeId),
    membership.role === "student" ? studentHomework(caller, membership) : listHomework(membership.collegeId),
  ]);
  if (!collegeSnap.exists) throw new HttpError(404, "Your college was removed.");
  const college = collegeSnap.data();

  if (membership.role === "student") {
    const cls = classes.find((c) => c.id === membership.classId);
    return {
      role: "student",
      college: { name: college.name, city: college.city, status: collegeStatus(college) },
      class: cls ? { name: cls.name, exam: cls.exam, teacherName: cls.teacherName, focusHours: cls.focusHours || null } : null,
      rollNo: membership.rollNo || "",
      homework,
      announcements: announcements
        .filter((a) => !a.classId || a.classId === membership.classId)
        .slice(0, ANNOUNCEMENTS_SHOWN)
        .map(({ id, title, body, authorName, ts, classId }) => ({ id, title, body, authorName, ts, collegeWide: !classId })),
    };
  }

  const visibleClasses = lead ? classes : classes.filter((c) => c.teacherUid === caller.uid);
  const visibleIds = new Set(visibleClasses.map((c) => c.id));
  const studentMembers = members.filter((m) => m.role === "student" && (lead || visibleIds.has(m.classId)));
  const staff = members.filter((m) => STAFF_ROLES.includes(m.role));
  const [students, invites, staffSeen, battles] = await Promise.all([
    loadStudentSummaries(studentMembers),
    listInvites(membership.collegeId),
    lead ? lastSeenByUid(staff.map((m) => m.uid)) : Promise.resolve({}),
    lead ? recentClassBattles(membership.collegeId) : Promise.resolve([]),
  ]);
  const classSize = (id) => students.filter((st) => st.classId === id).length;
  const visibleHomework = homework.filter((h) => visibleIds.has(h.classId)).slice(0, HOMEWORK_SHOWN);

  const payload = {
    role: membership.role,
    me: { uid: caller.uid, name: membership.name },
    college: { name: college.name, city: college.city, status: collegeStatus(college), statusNote: college.statusNote || "" },
    classes: visibleClasses.map((c) => ({
      id: c.id, name: c.name, exam: c.exam, teacherUid: c.teacherUid || null, teacherName: c.teacherName || null,
      joinCode: c.joinCode, focusHours: c.focusHours || null, summary: summarizeGroup(students.filter((st) => st.classId === c.id)),
    })),
    students,
    invites: invites
      .filter((i) => visibleIds.has(i.classId))
      .map(({ key, classId, name, rollNo, phone, email, createdAt }) => ({ key, classId, name, rollNo, contact: phone || email, createdAt })),
    announcements: announcements
      .filter((a) => lead || !a.classId || visibleIds.has(a.classId))
      .slice(0, ANNOUNCEMENTS_SHOWN)
      .map((a) => ({ ...a, canDelete: lead || a.authorUid === caller.uid })),
    homework: visibleHomework.map((h) => homeworkSummary(h.id, h, classSize(h.classId))),
  };

  if (lead) {
    if (membership.role === "admin") payload.college.teacherCode = college.teacherCode;
    payload.unassignedStudents = students.filter((st) => !st.classId || !visibleIds.has(st.classId)).length;
    payload.teachers = teacherActivity(staff, {
      classes, students, announcements, battles, homework, lastSeen: staffSeen,
    });
  }
  return payload;
}

// Classroom battles this college ran (for the principal's teacher-activity report).
async function recentClassBattles(collegeId) {
  try {
    const snap = await adminDb.collection("battles").where("collegeId", "==", collegeId).limit(500).get();
    return snap.docs.map((d) => ({ host: d.data().host, createdAt: d.data().createdAt || 0 }));
  } catch (e) {
    console.warn("college battles lookup failed:", e.message);
    return [];
  }
}

// ---- focus mode ------------------------------------------------------------
// Class students only. Study hours come from the teacher (class.focusHours); students can also
// start their own sessions. The phone reports when the student leaves the app and comes back;
// the server keeps those reports inside the session and their teacher sees them.

const focusRef = (id) => adminDb.collection("focusSessions").doc(id);

async function studentClass(caller, membership) {
  if (!membership || membership.role !== "student" || !membership.classId) return null;
  const snap = await collegeRef(membership.collegeId).collection("classes").doc(membership.classId).get();
  return snap.exists ? { id: snap.id, ...snap.data() } : null;
}

function sessionForStudent(id, data) {
  return {
    id, kind: data.kind, startedAt: data.startedAt, plannedEnd: data.plannedEnd, endedAt: data.endedAt || null,
    awayCount: data.awayCount || 0, awayMs: data.awayMs || 0,
  };
}

// What the app needs on start: is this student in a class, the study hours, and any session
// running now (or the scheduled one already finished today).
async function focusStatus(caller) {
  const membership = await getMembership(caller.uid);
  const cls = await studentClass(caller, membership);
  if (!cls) return { inClass: false };
  const now = Date.now();
  const out = { inClass: true, className: cls.name, teacherName: cls.teacherName || "", focusHours: cls.focusHours || null, active: null, scheduledDone: false };
  const win = scheduledWindow(cls.focusHours, now);
  if (win) {
    const snap = await focusRef(`${caller.uid}_${win.key}`).get();
    if (snap.exists) {
      if (snap.data().endedAt) out.scheduledDone = true;
      else out.active = sessionForStudent(snap.id, snap.data());
    }
  }
  if (!out.active) {
    const self = await adminDb.collection("focusSessions").where("uid", "==", caller.uid).where("endedAt", "==", null).limit(5).get();
    const live = self.docs.find((d) => d.data().plannedEnd > now);
    if (live) out.active = sessionForStudent(live.id, live.data());
  }
  out.window = win ? { start: win.start, end: win.end } : null;
  return out;
}

async function focusStart(caller, membership, body) {
  const cls = await studentClass(caller, membership);
  if (!cls) throw new HttpError(403, "Focus mode is for students in a class.");
  const now = Date.now();
  const base = {
    uid: caller.uid, collegeId: membership.collegeId, classId: cls.id, name: membership.name || caller.name, rollNo: membership.rollNo || "",
    day: istParts(now).day, startedAt: now, endedAt: null, endReason: "", lastBeat: now, awayCount: 0, awayMs: 0, events: [],
  };
  if (body.kind === "scheduled") {
    const win = scheduledWindow(cls.focusHours, now);
    if (!win) throw new HttpError(400, "Study hours aren't on right now.");
    const ref = focusRef(`${caller.uid}_${win.key}`);
    // A session the student started on their own gives way to the study hours.
    const own = await adminDb.collection("focusSessions").where("uid", "==", caller.uid).where("endedAt", "==", null).limit(5).get();
    await Promise.all(own.docs.filter((d) => d.id !== ref.id && d.data().kind === "self")
      .map((d) => d.ref.update({ endedAt: Math.max(d.data().startedAt, Math.min(now, d.data().plannedEnd)), endReason: "Study hours started", lastBeat: now })));
    // One scheduled session per window: opening the app again picks the same one up.
    const data = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return snap.data();
      const fresh = { ...base, kind: "scheduled", plannedEnd: win.end };
      tx.set(ref, fresh);
      return fresh;
    });
    return { session: sessionForStudent(ref.id, data) };
  }
  const minutes = Number(body.minutes);
  if (!SELF_MINUTES.includes(minutes)) throw new HttpError(400, "Pick a length.");
  const status = await focusStatus(caller);
  if (status.active) return { session: status.active };
  const ref = adminDb.collection("focusSessions").doc();
  const data = { ...base, kind: "self", plannedEnd: now + minutes * 60000 };
  await ref.set(data);
  return { session: sessionForStudent(ref.id, data) };
}

async function ownSession(tx, caller, id) {
  const ref = focusRef(String(id || ""));
  const snap = await tx.get(ref);
  if (!snap.exists || snap.data().uid !== caller.uid) throw new HttpError(404, "That focus session isn't yours.");
  return { ref, data: snap.data() };
}

async function focusAway(caller, membership, body) {
  return adminDb.runTransaction(async (tx) => {
    const { ref, data } = await ownSession(tx, caller, body.sessionId);
    let ev;
    try {
      ev = checkAwayEvent(data, body, Date.now());
    } catch (e) {
      throw new HttpError(400, e.message);
    }
    const update = { lastBeat: Date.now() };
    if (ev) {
      update.awayCount = (data.awayCount || 0) + 1;
      update.awayMs = (data.awayMs || 0) + ev.ms;
      update.events = [...(data.events || []), ev].slice(-MAX_EVENTS);
    }
    tx.update(ref, update);
    return { ok: true, counted: Boolean(ev) };
  });
}

async function focusBeat(caller, membership, body) {
  return adminDb.runTransaction(async (tx) => {
    const { ref, data } = await ownSession(tx, caller, body.sessionId);
    if (!data.endedAt) tx.update(ref, { lastBeat: Date.now() });
    return { ok: true };
  });
}

async function focusEnd(caller, membership, body) {
  return adminDb.runTransaction(async (tx) => {
    const { ref, data } = await ownSession(tx, caller, body.sessionId);
    if (data.endedAt) return { ok: true };
    const now = Date.now();
    const early = now < data.plannedEnd - 60000;
    const reason = cleanReason(body.reason);
    if (early && reason.length < REASON_MIN) throw new HttpError(400, "Tell your teacher why you're stopping early (a few words).");
    tx.update(ref, { endedAt: Math.min(now, data.plannedEnd), endReason: early ? reason : "", lastBeat: now });
    return { ok: true };
  });
}

// Teacher / admin: one day's focus sessions for a class, with every student listed.
async function focusReport(caller, membership, body) {
  requireStaff(membership);
  const { ref, data: cls } = await getManagedClass(caller, membership, body.classId);
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.day || "")) ? body.day : istParts().day;
  const [sessionsSnap, membersSnap] = await Promise.all([
    adminDb.collection("focusSessions").where("classId", "==", ref.id).where("day", "==", day).get(),
    adminDb.collection("memberships").where("collegeId", "==", membership.collegeId).where("classId", "==", ref.id).get(),
  ]);
  const now = Date.now();
  const sessions = sessionsSnap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((s) => s.collegeId === membership.collegeId)
    .map((s) => summarizeSession(s, now))
    .sort((a, b) => a.startedAt - b.startedAt);
  const students = membersSnap.docs
    .map((d) => ({ uid: d.id, ...d.data() }))
    .filter((m) => m.role === "student")
    .map((m) => ({ uid: m.uid, name: m.name || "Student", rollNo: m.rollNo || "", sessions: sessions.filter((s) => s.uid === m.uid) }))
    .sort((a, b) => String(a.rollNo || a.name).localeCompare(String(b.rollNo || b.name), undefined, { numeric: true }));
  return { day, focusHours: cls.focusHours || null, students };
}

// Actions that need no existing membership.
// College plans (seats a college paid for — lib/collegeLicense.js). Any signed-in student.
async function licenseStatus(caller) {
  return seatStatus(adminDb, caller.uid);
}

async function redeemLicense(caller, body) {
  try {
    const { sub, already } = await redeemCode(adminDb, {
      uid: caller.uid, code: body.code, profile: { name: caller.name, email: caller.email, phone: caller.phone },
    });
    return { ok: true, already, subscription: sub };
  } catch (e) {
    if (e.status && e.status < 500) throw new HttpError(e.status, e.message);
    throw e;
  }
}

async function leaveLicense(caller) {
  const freed = await releaseSeat(adminDb, caller.uid);
  if (!freed) throw new HttpError(404, "You're not on a college plan.");
  return { ok: true, subscription: { active: false, expiresAt: 0 } };
}

const OPEN_ACTIONS = {
  me,
  licenseStatus,
  redeemLicense,
  leaveLicense,
  createCollege,
  join,
  acceptInvite: (caller, body) => respondInvite(caller, body, true),
  declineInvite: (caller, body) => respondInvite(caller, body, false),
  focusStatus,
};

const MEMBER_ACTIONS = {
  dashboard, leave, createClass, updateClass, deleteClass, regenerateCode,
  addStudents, cancelInvite, updateStudent, removeMember, bulkStudents, addTeacher, setRole, postAnnouncement, deleteAnnouncement,
  focusStart, focusAway, focusBeat, focusEnd, focusReport,
  homeworkOptions, createHomework, homeworkDetail, deleteHomework, homeworkGet, submitHomework,
};

// Staff actions still allowed while a college is suspended.
const READ_ONLY_ACTIONS = new Set(["dashboard", "leave", "focusReport", "homeworkDetail", "homeworkOptions"]);

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const body = req.body || {};

  try {
    const caller = await getCaller(req);
    let result;
    if (Object.hasOwn(OPEN_ACTIONS, body.action)) result = await OPEN_ACTIONS[body.action](caller, body);
    else if (Object.hasOwn(MEMBER_ACTIONS, body.action)) {
      const membership = await getMembership(caller.uid);
      if (membership && membership.role !== "student" && !READ_ONLY_ACTIONS.has(body.action)) {
        const blocked = collegeBlockReason((await collegeRef(membership.collegeId).get()).data(), true);
        if (blocked) throw new HttpError(403, blocked);
      }
      result = await MEMBER_ACTIONS[body.action](caller, membership, body);
    }
    else throw new HttpError(400, "Unknown action");
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(`college ${body.action} error:`, err);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
  }
}
