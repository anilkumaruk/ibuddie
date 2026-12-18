# Email (Resend)

iBuddie sends email through [Resend](https://resend.com). Free plan: 3,000 emails a month,
100 a day. The app never sends more than `EMAIL_DAILY_LIMIT` (default 100) in one day;
whatever doesn't fit goes out on the next days automatically.

## What gets sent

| Email | When | Can students turn it off? |
|---|---|---|
| Welcome | Right after a new account signs in with Google / email (accounts older than 3 days are skipped) | No (account email) |
| Plan receipt | When a plan starts or renews. Checked with Razorpay (`paid_count`) so only real payments trigger it | No |
| Plan ends soon | 3 days before a plan that won't renew ends | No |
| Weekly study summary | Sunday 10 am, to students active in the last 14 days | Yes |
| Announcements | From Admin → Email | Yes |

Phone-only and guest accounts have no email, so they get none of these.
Turn-offs: Settings → Notifications → Email updates, or the Unsubscribe link (Gmail's
one-click unsubscribe works too).

## Setup

1. Sign up at resend.com (free). Emails go out from hello@ibuddie.in, and student replies land in that inbox.
2. **Domains → Add domain** → `ibuddie.in` → region Mumbai (ap-south-1) if offered.
3. Add the DNS records Resend shows (a DKIM `TXT` like `resend._domainkey`, and an `MX` +
   `TXT` (SPF) on the `send` subdomain) at the place where ibuddie.in's DNS is managed.
   Wait until Resend shows **Verified**.
4. **API Keys → Create** with "Sending access", domain ibuddie.in. Copy it.
5. Vercel → Settings → Environment Variables (Production):

| Name | Value |
|---|---|
| `RESEND_API_KEY` | The key from step 4. **Secret.** |
| `EMAIL_UNSUB_SECRET` | Any long random text (letters and numbers). Signs unsubscribe links. **Secret.** |
| `EMAIL_FROM` | Optional. Default `iBuddie <hello@ibuddie.in>`. |
| `EMAIL_DAILY_LIMIT` | Optional. Default 100. Raise it if you move to a paid Resend plan. |

   `CRON_SECRET` (already set for WhatsApp) also protects the daily email job.
6. Redeploy, then Admin → Email → **Send test** to your own address.

## Code

- `lib/email.js` — templates, batching, week maths (unit tested in `lib/email.test.js`).
- `lib/emailJobs.js` — Firestore + Resend: preferences (`emailPrefs/{uid}`), the daily counter
  (`emailDaily/{day}`), announcements (`emailCampaigns`), the daily job (`emailRuns` log).
- `api/_routes/email.js` — `/api/email`: sync (app), get/save (Settings), daily (cron), unsubscribe.
- `api/_admin/email.js`, `src/admin/Email.jsx` — Admin → Email.
- Cron: `vercel.json` → `/api/email?action=daily` at 04:30 UTC (10 am IST).
