# WhatsApp message templates

Create these in **Meta Business Suite → WhatsApp Manager → Message templates → Create template**.
Use the **exact names** below, language **English (en)**. The app sends them by name
(`lib/whatsapp.js` → `TEMPLATES`). Meta usually approves within a day.

Variables are written `{{1}}`, `{{2}}`…; Meta asks for a sample value for each — use the samples given.

---

## 1. `ibuddie_welcome` — Category: **Marketing** (Meta rejects Utility for this text)

Sent once when a student turns on WhatsApp updates in Settings.

```
Hi {{1}}, welcome to iBuddie! 🎉

You'll now get study reminders and important updates from iBuddie on this number.

Ask your doubts any time at ai.ibuddie.in

Reply STOP to stop these messages.
```
Sample: `{{1}}` = Anil

## 2. `ibuddie_parent_welcome` — Category: **Marketing** (Meta rejects Utility for this text)

Sent once to a parent when a student adds them for the weekly report.

```
Namaste! {{1}} has added you on iBuddie to receive a short study report every Sunday.

It shows the doubts asked, mock tests taken, average score and study streak for the week.

Reply STOP to stop these messages.
```
Sample: `{{1}}` = Anil

## 3. `ibuddie_weekly_report` — Category: **Marketing** (Meta rejects Utility for this text)

Sent every Sunday at 7 pm IST to parents (and from Admin → WhatsApp → Send now).

```
iBuddie weekly report for {{1}} ({{2}})

📚 Doubts asked: {{3}}
📝 Mock tests: {{4}}
🎯 Average score: {{5}}
🔥 Study streak: {{6}} days

Keep encouraging! – Team iBuddie
```
Samples: Anil · 8–14 Dec · 12 · 2 · 72% · 4

## 4. `ibuddie_announcement` — Category: **Marketing**

Sent from Admin → WhatsApp → Send an announcement.

```
📢 iBuddie update

{{1}}

Open iBuddie: ai.ibuddie.in
Reply STOP to stop updates.
```
Sample: `{{1}}` = KCET 2027 registration is open. Watch the new Physics lessons in AI Lecture.

---

## Vercel settings (Production)

| Name | Value |
|---|---|
| `WHATSAPP_TOKEN` | Permanent access token from Meta (System user → Generate token, with `whatsapp_business_messaging` permission). **Secret.** |
| `CRON_SECRET` | Any long random text. Vercel sends it to the Sunday job so nobody else can trigger it. **Secret.** |
| `WHATSAPP_PHONE_ID` | 1519891404542710 (set in Vercel). |

## Costs (Meta, India, approx.)

All four templates are Marketing (Meta would not accept Utility), so each message ≈ ₹0.80. Meta bills the card
on your WhatsApp Business account.
