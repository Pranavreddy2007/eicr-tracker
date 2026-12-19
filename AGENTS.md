# Instructions for coding agents

EICR Tracker is a small PWA for a UK landlord. It stores the EICR, gas safety certificate, tenancy agreement and EPC of each property and sends reminders before they expire. Real people use the live app.

Read `README.md` for setup and `HANDOVER.md` for the current state.

## Stack

- Next.js 15 (App Router), React 19, TypeScript (strict)
- Supabase: Postgres, Auth, Storage
- Vercel: hosting and a daily cron job
- Resend for email, `web-push` for notifications
- Plain CSS in `app/globals.css`. There is no Tailwind and no component library.

## Commands

```bash
npm ci               # install
npm run dev          # http://localhost:3000
npx tsc --noEmit     # type check
npm run build        # production build (also checks types)
```

There are no automated tests and no linter. Before you commit, run the build. For a change to dates, reminders or CSV, also test the function with real examples.

The build needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Placeholder values are sufficient for a build, but not to sign in.

## Where things are

| Task | File |
|---|---|
| Reminder levels, email text, push text | `app/api/cron/expiry-check/route.ts` |
| Account creation with an invite code | `app/api/signup/route.ts` |
| Save, remove and test push devices | `app/api/push/*/route.ts` |
| Send push messages | `lib/push.ts` |
| Property list, CSV menu | `components/Dashboard.tsx` |
| Add, edit, delete, PDF upload | `components/PropertyForm.tsx` |
| Settings for each document type (columns, years, names, status text) | `lib/certificates.ts` |
| Date rules and status colours | `lib/dates.ts` |
| Sign-in check for each request | `middleware.ts` |
| Tables, security rules, storage bucket | `supabase/schema.sql` |

## Rules

**Deployment**
- A push to `main` deploys to production immediately. Work on a branch and open a pull request.
- Code changes do not update the database. Run SQL changes by hand in the Supabase SQL Editor, before you deploy code that needs them.

**Secrets**
- The repository is public. Do not commit keys, the invite code, real email addresses or property data.
- If you add an environment variable, also add it to `.env.example` and to the table in `README.md`.

**Security**
- `createServiceClient()` ignores Row Level Security. Use it only in server routes. When you use it, filter by the signed-in user's id yourself.
- Keep Row Level Security on for every table. Give each new table its own policies.
- Keep public sign-up OFF in Supabase. Accounts are made only by `/api/signup`.
- `middleware.ts` excludes `api/cron`, because that route checks `CRON_SECRET` itself. Keep that check.

**Dates**
- Dates are `YYYY-MM-DD` strings, and "today" is the date in the UK. Use the functions in `lib/dates.ts`. Do not use `new Date(string)` for date rules: it causes one-day errors.
- The expiry rule (EICR 5 years, gas 1 year, EPC 10 years, tenancy none) is in two places: `lib/certificates.ts` and the trigger in `schema.sql`. Keep them the same.

**Certificates**
- The EICR uses the columns without a prefix (`expiry_date`). The others use the `gas_`, `tenancy_` and `epc_` columns. Read them with `certificateOf()` and `statusOf()`.
- To add a document type, add it to `KINDS` and `CERTIFICATES` in `lib/certificates.ts`, then follow the type errors.
- Check an uploaded PDF path with `isOwnPath()` before you sign it with the service client.

**Reminders**
- The tables `reminder_log` (EICR), `gas_reminder_log`, `tenancy_reminder_log` and `epc_reminder_log` stop duplicate reminders. One row is one property, one expiry date and one level.
- The job records a reminder only after email or push succeeds. Keep this order, so that a failed send is tried again the next day.
- To test, use `?preview=1`. Without it, the job sends real messages to real people.

**Database changes**
- `schema.sql` must stay safe to run again: use `if not exists`, `or replace`, and `drop policy if exists`.

**Design and text**
- Use the CSS variables at the top of `app/globals.css`. The app has a light theme only.
- Make tap targets 48 px high or more (`--tap`). Most use is on an iPhone.
- Write interface text in plain British English.

**Service worker**
- `public/sw.js` must not cache property data.
- If you change a precached file, increase the version in the `CACHE` name.
