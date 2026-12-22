import { HttpError } from "./shared.js";
import { logAdmin } from "./log.js";
import { emailOverview, startCampaign, emailLog } from "../../lib/emailJobs.js";

// Admin → Email: today's sending allowance, past announcements and daily runs, and new
// announcements (test to one address first, then to a group).

export const EMAIL_ACTIONS = {
  async "email-overview"() {
    return emailOverview();
  },

  // Sent-email log: who got which email, when, and what it said.
  async "email-log"({ email, before }) {
    return emailLog({ email: String(email || "").slice(0, 200), before });
  },

  async "email-campaign"({ subject, text, audience, testEmail }, admin) {
    try {
      const result = await startCampaign({ subject, text, audience, testEmail, by: admin.email || null });
      if (!testEmail) await logAdmin(admin, "email-campaign", audience, { total: result.total, sent: result.sent });
      return result;
    } catch (e) {
      if (e.status) throw new HttpError(e.status, e.message);
      throw e;
    }
  },
};
