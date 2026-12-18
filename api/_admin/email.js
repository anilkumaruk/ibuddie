import { HttpError } from "./shared.js";
import { logAdmin } from "./log.js";
import { emailOverview, startCampaign } from "../../lib/emailJobs.js";

// Admin → Email: today's sending allowance, past announcements and daily runs, and new
// announcements (test to one address first, then to a group).

export const EMAIL_ACTIONS = {
  async "email-overview"() {
    return emailOverview();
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
