// One Node.js function serving every handler in api/_routes/.
//
// Vercel's Hobby plan caps a deployment at 12 Node.js serverless functions. Files and
// folders starting with "_" inside api/ are not deployed as functions, so handlers live in
// api/_routes/ and vercel.json rewrites /api/<name> → /api/router?route=<name>. URLs the app
// calls are unchanged, and adding an endpoint no longer uses up a function slot.
//
// Not routed here:
//  - Edge functions (ask, pyq, mock-test, …) — they don't count toward the cap.
//  - razorpay-webhook.js — it reads the raw request body to verify Razorpay's signature,
//    which needs bodyParser disabled for that function alone.
//
// To add an endpoint: create api/_routes/<name>.js exporting `default async (req, res)`,
// then add one line to ROUTES. Imports stay lazy so each request only loads its handler.

const ROUTES = {
  account: () => import("./_routes/account.js"),
  admin: () => import("./_routes/admin.js"),
  bank: () => import("./_routes/bank.js"),
  battle: () => import("./_routes/battle.js"),
  "season-pass": () => import("./_routes/season-pass.js"),
  trial: () => import("./_routes/trial.js"),
  "cancel-subscription": () => import("./_routes/cancel-subscription.js"),
  college: () => import("./_routes/college.js"),
  "create-subscription": () => import("./_routes/create-subscription.js"),
  email: () => import("./_routes/email.js"),
  feedback: () => import("./_routes/feedback.js"),
  "guest-quota": () => import("./_routes/guest-quota.js"),
  "lesson-videos": () => import("./_routes/lesson-videos.js"),
  ncert: () => import("./_routes/ncert.js"),
  public: () => import("./_routes/public.js"),
  "send-otp": () => import("./_routes/send-otp.js"),
  usage: () => import("./_routes/usage.js"),
  "verify-otp": () => import("./_routes/verify-otp.js"),
  whatsapp: () => import("./_routes/whatsapp.js"),
  "verify-subscription": () => import("./_routes/verify-subscription.js"),
};

// Hobby's ceiling; admin video uploads and the AI usage reports are the slowest handlers.
export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  const route = String(req.query?.route || "");
  if (!Object.hasOwn(ROUTES, route)) {
    return res.status(404).json({ error: "Not found" });
  }
  const { default: routeHandler } = await ROUTES[route]();
  return routeHandler(req, res);
}

export { ROUTES };
