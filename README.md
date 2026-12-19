# EICR Tracker

A Progressive Web App (PWA) to track the EICR, gas safety certificate, tenancy agreement and EPC of each property.

New to the project? Read [HANDOVER.md](HANDOVER.md) for the current state and the open items. Coding agents must read [AGENTS.md](AGENTS.md).

- **Data:** stored in a Supabase PostgreSQL database on a server. The app does not keep data in browser storage. A browser refresh, a new phone or a cleared cache does not delete data.
- **Login:** Supabase Auth (email and password). A new account needs an invite code. Row Level Security (RLS) lets only your account read or change your rows and PDFs.
- **Alerts:** a Vercel Cron Job runs each day at 07:00 UTC. It sends each account its own reminders at 60 days, 30 days and 7 days before expiry, and one at expiry. Reminders go by email (through Resend) and by push notification.
- **Mobile:** installs to the home screen on iPhone and Android, opens in standalone (full-screen app) mode, light UI, large tap targets.
- **Backup:** CSV export and CSV import.

---

## 1. Project structure

```
eicr-tracker/
├── app/
│   ├── api/cron/expiry-check/route.ts   Daily reminder job (Vercel Cron, email + push)
│   ├── api/push/subscribe/route.ts      Saves and removes push devices
│   ├── api/push/test/route.ts           Sends a test notification
│   ├── api/signup/route.ts              Makes an account (needs the invite code)
│   ├── login/page.tsx                    Sign-in screen
│   ├── signup/page.tsx                   Create-account screen
│   ├── layout.tsx                        PWA meta tags, manifest link, service worker
│   ├── page.tsx                          Dashboard (server: loads data from Supabase)
│   ├── icon.png                          Browser tab icon
│   └── globals.css                       Colours, type and all styles
├── components/
│   ├── Dashboard.tsx                     List, colour status, summary, CSV export/import
│   ├── PropertyForm.tsx                  Add / edit / delete, auto expiry, PDF upload
│   ├── RemindersPanel.tsx                Push notification settings for this device
│   ├── Logo.tsx                          App logo
│   └── RegisterSW.tsx                    Registers the service worker
├── lib/
│   ├── supabase/client.ts                Browser Supabase client
│   ├── supabase/server.ts                Server client + service-role client (API routes only)
│   ├── certificates.ts                   Settings for each document type (EICR, gas, tenancy, EPC)
│   ├── push.ts                           Sends push notifications
│   ├── dates.ts                          UK-time date logic, status rules
│   ├── csv.ts                            CSV export / import
│   └── types.ts
├── public/
│   ├── manifest.json                     PWA manifest
│   ├── sw.js                             Service worker (offline page + push, no data cache)
│   ├── offline.html
│   └── icons/                            192, 512, maskable 512, Apple touch icon
├── supabase/schema.sql                   Database tables, RLS, storage bucket
├── middleware.ts                         Session refresh + redirect to /login
├── vercel.json                           Cron schedule
├── .env.example                          All environment variables
├── AGENTS.md, CLAUDE.md                  Rules for coding agents
├── HANDOVER.md                           Current state and open items
├── .github/workflows/ci.yml              Builds each pull request
└── package.json
```

### Four documents for each property

Use the switch at the top of the list to change between **Electrical (EICR)**, **Gas safety**, **Tenancy** and **EPC**. The property name, address and notes are shared. Each document has its own dates, link, PDF and reminders. The EPC also has an optional rating (A to G). If you delete a property, you delete all four.

A tenancy with a start date and no end date shows as **Rolling** and gets no reminders.

### Status rules

| Colour | Rule |
|---|---|
| Green — Valid | More than 60 days left |
| Amber — Due soon | 60 days or less left (includes the expiry day) |
| Red — Expired | Expiry date is in the past |
| Grey — No report / no record | No dates entered |

The list is sorted by expiry date, soonest first. Properties with no date go to the end.

### Expiry date

When you enter an issue date, the app sets the expiry date. An EICR gets 5 years, a gas safety certificate 1 year and an EPC 10 years. A tenancy gets no end date: since 1 May 2026, tenancies in England roll on. Add an end date only if a tenancy is due to end. To use a different date, tick **"Set the expiry date manually"**. The database also does this calculation (a trigger), so CSV rows with only an issue date also get an expiry date.

---

## 2. Set up Supabase (free)

1. Go to <https://supabase.com> and create an account.
2. Click **New project**.
   - Name: `eicr-tracker`.
   - Database password: make a strong password and keep it safe.
   - Region: **West EU (London)**.
   - Click **Create new project**. Wait 1–2 minutes.
3. Open **SQL Editor** → **New query**.
4. Open the file `supabase/schema.sql`. Copy all of the text into the editor. Click **Run**. You must see "Success. No rows returned".
5. Make your login account (or use the `/signup` page after you deploy):
   - Go to **Authentication** → **Users** → **Add user** → **Create new user**.
   - Enter your email and a strong password.
   - Tick **Auto Confirm User**. Click **Create user**.
6. Turn off public sign-up. The `/signup` page still works, because it uses the server key and the invite code:
   - Go to **Authentication** → **Sign In / Providers** (on some versions: **Providers** → **Email**, or **Settings**).
   - Turn **OFF** "Allow new users to sign up". Click **Save**.
7. Get your keys:
   - Go to **Project Settings** → **API Keys** (or **API**).
   - Copy the **Project URL** → this is `NEXT_PUBLIC_SUPABASE_URL`.
   - Copy the **anon** key (or the **publishable** key, `sb_publishable_…`) → `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   - Copy the **service_role** key (or a **secret** key, `sb_secret_…`) → `SUPABASE_SERVICE_ROLE_KEY`.

> **WARNING:** The service_role / secret key ignores all security rules. Put it only in Vercel environment variables. Do not put it in code, in Git, or in a message.

> **NOTE:** Supabase pauses a free project after a period with no activity. The daily cron job reads the database each day, which counts as activity. If a pause occurs, your data stays in the database. Click **Restore project** in the Supabase dashboard to start it again.

---

## 3. Set up Resend (free)

1. Go to <https://resend.com>. Make an account.
2. Go to **API Keys** → **Create API Key**. Permission: **Sending access**. Copy the key (starts with `re_`) → `RESEND_API_KEY`.
3. Reminders go to the email address of each EICR Tracker account. There is no separate setting for this.

> **NOTE:** With no verified domain, Resend sends only from `onboarding@resend.dev` and only **to the email of your Resend account**. Thus emails to all other accounts fail until you verify a domain. To do this, add your domain in Resend → **Domains**, add the DNS records it shows, then set `RESEND_FROM=EICR Tracker <alerts@yourdomain.com>`.

### Push notification keys

Run this command one time:

```bash
npx web-push generate-vapid-keys
```

Put the public key in `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and the private key in `VAPID_PRIVATE_KEY`. If you change the pair later, each person must turn notifications off and on again.

---

## 4. Put the code on GitHub

1. Create an account at <https://github.com> (if you do not have one).
2. Fork this repository, or ask the owner to transfer it to you.
3. Copy it to your computer: `git clone https://github.com/YOUR-USERNAME/eicr-tracker.git`

> **NOTE:** The `.gitignore` file keeps `.env.local` (your keys) out of Git.

---

## 5. Deploy to Vercel (free)

1. Go to <https://vercel.com>. Sign up with your GitHub account.
2. Click **Add New…** → **Project**. Find `eicr-tracker` and click **Import**.
3. Framework Preset: **Next.js** (set automatically). Do not change the build settings.
4. Open **Environment Variables**. Add each of these:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon / publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase service_role / secret key |
   | `RESEND_API_KEY` | Resend API key |
   | `SIGNUP_CODE` | Invite code for new accounts. Use a long random value. If empty, sign-up is closed |
   | `CRON_SECRET` | A long random string (see below) |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public push key |
   | `VAPID_PRIVATE_KEY` | Private push key |
   | `VAPID_SUBJECT` | `mailto:` and a contact email address |
   | `RESEND_FROM` | Optional. Default: `EICR Tracker <onboarding@resend.dev>` |

   To make a random `CRON_SECRET`, run `openssl rand -hex 32` in a terminal, or use a password manager to make a 40-character password (letters and numbers only).

5. Click **Deploy**. Wait 1–2 minutes. Vercel gives you a URL, for example `https://eicr-tracker-abc.vercel.app`.
6. Add one more variable: `APP_URL` = your Vercel URL (it puts an "Open EICR Tracker" link in the emails). Then go to **Deployments** → **⋯** on the latest deployment → **Redeploy**.
7. In Supabase, go to **Authentication** → **URL Configuration**. Set **Site URL** to your Vercel URL. Click **Save**.
8. Open your Vercel URL. Sign in with the email and password from step 2.5.

> **UPDATES:** When a new version changes `supabase/schema.sql`, run the whole file again in the SQL Editor **before** you deploy. It keeps your data.

> **IMPORTANT:** If you change an environment variable in Vercel, you must **Redeploy** for the change to have an effect.

---

## 6. Test the daily reminders

Vercel reads `vercel.json` and makes the cron job automatically. You can see it at **Project** → **Settings** → **Cron Jobs**. On the free (Hobby) plan it runs one time each day, at a time between 07:00 and 07:59 UTC.

To test it now:

1. Add a test property with an expiry date less than 60 days from today.
2. **Preview** (no message is sent, nothing is recorded):
   ```bash
   curl -H "Authorization: Bearer YOUR_CRON_SECRET" "https://YOUR-APP.vercel.app/api/cron/expiry-check?preview=1"
   ```
3. **Send** the real reminders. This sends to **every** account that has a reminder due:
   ```bash
   curl -H "Authorization: Bearer YOUR_CRON_SECRET" "https://YOUR-APP.vercel.app/api/cron/expiry-check"
   ```
   Or click **Run** next to the job in **Settings** → **Cron Jobs**.
4. Check your inbox (and the spam folder).

How the reminders work:

- Levels: **60 days, 30 days, 7 days, expired**. Each document gets each level one time.
- If a day is missed, the next run still sends the reminder.
- If you add a property that already has 20 days left, you get the 30-day reminder (not the 60-day reminder).
- When you renew a certificate (new expiry date), the reminders start again for the new date.
- If email and push both fail, nothing is recorded, so the job tries again the next day. If one of them succeeds, the reminder counts as sent.

---

## 7. Install on your phone

**iPhone (Safari):**
1. Open your Vercel URL in **Safari**.
2. Tap the **Share** button (square with arrow).
3. Tap **Add to Home Screen** → **Add**.
4. Open the app from the new icon. It opens without the Safari address bar.

**Android (Chrome):**
1. Open your Vercel URL in **Chrome**.
2. Tap **⋮** → **Install app** (or **Add to Home screen**).
3. Open the app from the new icon.

**Notifications:** open the app from the new icon, then tap **Turn on notifications** → **Allow** → **Send a test**. An iPhone needs iOS 16.4 or later.

You stay signed in. Data is the same on the phone and the desktop because it comes from the same database.

---

## 8. Backups

- **Export:** tap **⋯** → **Export CSV backup**. You get `eicr-backup-YYYY-MM-DD.csv`. Open it in Excel or Google Sheets.
- **Import:** tap **⋯** → **Import CSV**.
  - Rows **with** an `id` are updated (or added again, if they were deleted).
  - Rows **without** an `id` are added as new properties.
  - Dates can be `YYYY-MM-DD` or `DD/MM/YYYY`.
  - Use an exported file as a template.
  - A file without the `gas_…`, `tenancy_…` or `epc_…` columns does not change those details.
- The CSV has the storage path of uploaded PDFs, not the PDF files. To keep a copy of the PDFs, download them from Supabase → **Storage** → **certificates**.
- Supabase also keeps its own database backups. Do a CSV export from time to time as an extra copy.

---

## 9. Run on your computer (optional)

Requires Node.js 20 or later.

```bash
cd eicr-tracker
cp .env.example .env.local     # then put your real keys in .env.local
npm install
npm run dev
```

Open <http://localhost:3000>. The service worker operates only in production builds (`npm run build && npm start`).

---

## 10. Security summary

- All pages except `/login` and `/signup` need a signed-in user (`middleware.ts`).
- RLS on `properties` and on Storage: a user can read and change only their own rows and files.
- Public sign-up is off in Supabase. A person needs the invite code (`SIGNUP_CODE`) to make an account.
- The PDF bucket is private. The app shows PDFs through signed links that stop working after 6 hours (7 days in emails).
- The cron route needs `Authorization: Bearer CRON_SECRET`. Vercel sends this header automatically.
- The service-role key is used only on the server, in the cron, sign-up and push routes.

## 11. Problems and solutions

| Problem | Solution |
|---|---|
| "Incorrect email or password" | In Supabase → Authentication → Users, make sure the user is **confirmed**. Reset the password there if necessary. |
| Page shows "Could not load data" | Make sure you ran `supabase/schema.sql`. Make sure the Vercel URL and anon key are correct, then redeploy. |
| PDF upload fails | Make sure the `certificates` bucket exists (run `schema.sql` again). The file must be a PDF of 10 MB or less. |
| No reminder email | Run the preview command. Check `RESEND_API_KEY` and `CRON_SECRET`, then redeploy. Without a verified domain, only the owner of the Resend account gets emails. Check the spam folder. |
| Cron returns 401 | `CRON_SECRET` in your command is not the same as in Vercel. |
| "This browser cannot show notifications" | On iPhone, open the app from the Home Screen icon (iOS 16.4 or later). Make sure the VAPID keys are set, then redeploy. |
| Old version shows on phone | Close the app fully and open it again. |
