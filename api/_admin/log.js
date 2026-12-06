import { adminDb } from "../../lib/firebaseadmin.js";

// adminLog/{auto}: who did what in the admin panel. One write per change; never blocks the
// change itself if logging fails.
export async function logAdmin(admin, action, target, detail = {}) {
  try {
    await adminDb.collection("adminLog").add({ at: Date.now(), by: admin.email || admin.uid, action, target: target || null, detail });
  } catch (e) {
    console.error("adminLog write failed:", e.message);
  }
}
