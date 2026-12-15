import { HttpError } from "./shared.js";
import { logAdmin } from "./log.js";
import { whatsappOverview, broadcast, sendWeeklyReports } from "../../lib/whatsappJobs.js";

// Admin → WhatsApp: how many students/parents have it on, past sends, announcements, and a
// manual run of the weekly parent report.

const wrap = async (fn) => {
  try {
    return await fn();
  } catch (e) {
    if (e.status) throw new HttpError(e.status, e.message);
    throw e;
  }
};

export const WHATSAPP_ACTIONS = {
  async "whatsapp-overview"() {
    return whatsappOverview();
  },

  async "whatsapp-broadcast"({ text, audience, testPhone }, admin) {
    const result = await wrap(() => broadcast({ text, audience, testPhone, by: admin.email || null }));
    if (!testPhone) await logAdmin(admin, "whatsapp-broadcast", audience, { sent: result.sent, failed: result.failed });
    return result;
  },

  async "whatsapp-weekly-now"(_body, admin) {
    const result = await sendWeeklyReports();
    await logAdmin(admin, "whatsapp-weekly-now", "all", result);
    return result;
  },
};
