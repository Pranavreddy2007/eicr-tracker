# Handover

Status on 16 December 2026.

## What works

- Accounts with email, password and an invite code. Each account sees only its own properties.
- Add, edit and delete properties, with a certificate link or a PDF (10 MB maximum).
- Separate EICR, gas safety, tenancy and EPC details for each property, with an EPC rating.
- List sorted by expiry date, with green, amber and red status.
- Daily reminders at 60, 30 and 7 days, and at expiry, by email and by push notification.
- CSV export and import.
- Install on an iPhone or Android home screen.

## Open items

1. **Email to other people needs a domain.** Without a verified domain, Resend sends only to the address that owns the Resend account. Verify a domain, then set `RESEND_FROM`.
2. **Test push on a real iPhone.** The server side was tested. No delivery to a real phone was confirmed when this file was written.
3. **The expiry day has two descriptions.** On the last day, the app shows "Due soon", but the email says "EXPIRED". Choose one.
4. **No password reset.** There is no "forgot password" page. An administrator must reset the password in Supabase.
5. **No automated tests.** Start with `lib/dates.ts`, `lib/csv.ts` and the reminder levels.
6. **`npm audit` reports PostCSS through Next.js 15.** The fix that npm offers is Next.js 16, which is a major upgrade. Do it on a branch.

## What the new owner needs

Access to the code is not access to the live app. The live app uses four services:

| Service | What it holds | What to do |
|---|---|---|
| GitHub | Code | Add the new owner as a collaborator, or transfer the repository |
| Vercel | Hosting, environment variables, cron job | Transfer the project, or import the repository into a new project |
| Supabase | Accounts, properties, PDFs | Invite the new owner to the organisation, or transfer the project |
| Resend | Email sending | The new owner makes an account and a new API key |

Choose one of these two methods:

- **Keep the live app:** transfer the services. The accounts and data stay.
- **Start again:** follow `README.md` with new accounts. The old data does not move. A CSV export moves the property details, but not the PDFs, the logins or the reminder history.

## Checklist

- [ ] Give the new owner access to each service above.
- [ ] Send secrets through a password manager. Do not use GitHub, email or chat.
- [ ] After the transfer, replace `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CRON_SECRET` and `SIGNUP_CODE`.
- [ ] Keep the VAPID pair. If it changes, each person must turn notifications off and on again.
- [ ] If the address of the app changes, update `APP_URL` in Vercel and **Site URL** in Supabase.
- [ ] Redeploy, then run the reminder job with `?preview=1`.
- [ ] Tell the people who use the app who now has access to their data.
