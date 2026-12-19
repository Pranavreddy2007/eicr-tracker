import { NextResponse, type NextRequest } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { addDays, daysUntil, formatDate, todayISO } from '@/lib/dates';
import { pushConfigured, sendPush } from '@/lib/push';
import { CERTIFICATES, KINDS, certificateOf, isOwnPath, whenText } from '@/lib/certificates';
import type { CertificateKind, Property } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Daily check, started by Vercel Cron (see vercel.json).
 *
 * Checks four documents for each property: EICR, gas safety certificate, tenancy end date and EPC.
 * A tenancy without an end date gets no reminders.
 * Reminder levels: 60 days, 30 days, 7 days, and "expired" (0).
 * Each account gets its own reminders: one email to the account's email address,
 * and one push notification to each of its devices.
 * Each certificate gets each level ONE time per expiry date
 * (see tables reminder_log, gas_reminder_log, tenancy_reminder_log and epc_reminder_log).
 * If a daily run is missed, the next run still sends the reminder, because the
 * check is "days left <= level", not "days left == level".
 * When you renew a certificate (new expiry date), the reminders start again.
 *
 * Test without sending email:
 *   curl -H "Authorization: Bearer $CRON_SECRET" "https://YOUR-APP/api/cron/expiry-check?preview=1"
 */

const LEVELS = [0, 7, 30, 60]; // smallest first

type Item = {
  id: string;
  user_id: string;
  kind: CertificateKind;
  name: string;
  address: string | null;
  expiry_date: string;
  days: number;
  level: number;
  link: string | null;
};

function nounFor(kind: CertificateKind): string {
  return CERTIFICATES[kind].noun;
}

/** "EICR" or "Gas safety certificate" */
function titleFor(kind: CertificateKind): string {
  const noun = nounFor(kind);
  return noun[0].toUpperCase() + noun.slice(1);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function levelFor(days: number): number | null {
  for (const level of LEVELS) if (days <= level) return level;
  return null;
}

function levelText(kind: CertificateKind, level: number): string {
  return level === 0 ? CERTIFICATES[kind].verb.past.toUpperCase() : `${level}-day reminder`;
}

function buildEmail(items: Item[], appUrl: string | undefined) {
  const expired = items.filter((i) => i.level === 0).length;
  const subject =
    expired > 0
      ? `⚠️ ${expired} document(s) expired or ended — ${items.length} reminder(s)`
      : `Property reminder: ${items.length} document(s) due soon`;

  const rows = items
    .map((i) => {
      const colour = i.days <= 0 ? '#991B1B' : '#9A3412';
      const link = i.link
        ? `<a href="${escapeHtml(i.link)}" style="color:#0F3D3E">Open document</a>`
        : '<span style="color:#6b7280">No document link</span>';
      return `
        <tr>
          <td style="padding:12px;border-bottom:1px solid #E4E2DC">
            <strong>${escapeHtml(i.name)}</strong><br/>
            ${titleFor(i.kind)}<br/>
            <span style="color:#6b7280;white-space:pre-line">${escapeHtml(i.address ?? '')}</span>
          </td>
          <td style="padding:12px;border-bottom:1px solid #E4E2DC;white-space:nowrap">
            ${formatDate(i.expiry_date)}<br/>
            <strong style="color:${colour}">${whenText(i.kind, i.days)}</strong><br/>
            <span style="color:#6b7280;font-size:12px">${levelText(i.kind, i.level)}</span>
          </td>
          <td style="padding:12px;border-bottom:1px solid #E4E2DC">${link}</td>
        </tr>`;
    })
    .join('');

  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:640px;margin:0 auto;color:#18191B">
      <h2 style="margin:0 0 8px;color:#0F3D3E">Property document reminder</h2>
      <p style="margin:0 0 16px;color:#374151">These documents expire or end soon, or have already done so:</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead>
          <tr style="text-align:left;background:#F1EFEA">
            <th style="padding:10px 12px">Property</th>
            <th style="padding:10px 12px">Date</th>
            <th style="padding:10px 12px">Document</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      ${appUrl ? `<p style="margin-top:20px"><a href="${escapeHtml(appUrl)}" style="color:#0F3D3E">Open EICR Tracker</a></p>` : ''}
      <p style="margin-top:20px;color:#9ca3af;font-size:12px">Uploaded PDF links in this email stop working after 7 days.</p>
    </div>`;

  const text = items
    .map(
      (i) =>
        `${i.name}${i.address ? ` — ${i.address.replace(/\n/g, ', ')}` : ''}\n` +
        `  ${titleFor(i.kind)}\n` +
        `  Date: ${formatDate(i.expiry_date)} (${whenText(i.kind, i.days)}, ${levelText(i.kind, i.level)})\n` +
        `  Document: ${i.link ?? 'no link'}`,
    )
    .join('\n\n');

  return { subject, html, text: `Property document reminder\n\n${text}\n` };
}

function pushText(items: Item[]): { title: string; body: string } {
  if (items.length === 1) {
    const i = items[0];
    const when = whenText(i.kind, i.days);
    return { title: `${titleFor(i.kind)} reminder`, body: `${i.name}: the ${nounFor(i.kind)} ${when}.` };
  }
  const expired = items.filter((i) => i.days <= 0).length;
  const lead = expired ? `${expired} expired, ` : '';
  return {
    title: 'Property reminders',
    body: `${items.length} documents need attention (${lead}soonest: ${items[0].name}).`,
  };
}

async function sendEmail(to: string, email: { subject: string; html: string; text: string }): Promise<string | null> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return 'RESEND_API_KEY is not set';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'EICR Tracker <onboarding@resend.dev>',
      to: [to],
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
  });
  if (res.ok) return null;
  return `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const preview = request.nextUrl.searchParams.get('preview') === '1';
  const supabase = createServiceClient();
  const today = todayISO();

  // Group the reminders that are due by account.
  const byUser = new Map<string, Item[]>();
  // If the check of one certificate type fails, the other type must still send its reminders.
  const checkErrors: string[] = [];

  for (const kind of KINDS) {
    const { columns, logTable } = CERTIFICATES[kind];

    const { data: props, error } = await supabase
      .from('properties')
      .select('*')
      .not(columns.expiry, 'is', null)
      .lte(columns.expiry, addDays(today, Math.max(...LEVELS)));
    if (error) {
      checkErrors.push(`${kind}: ${error.message}`);
      continue;
    }
    const rows = (props ?? []) as (Property & { user_id: string })[];
    if (rows.length === 0) continue;

    const { data: logs, error: logErr } = await supabase
      .from(logTable)
      .select('property_id, expiry_date, threshold')
      .in('property_id', rows.map((r) => r.id));
    if (logErr) {
      checkErrors.push(`${kind}: ${logErr.message}`);
      continue;
    }
    const sentKeys = new Set((logs ?? []).map((l) => `${l.property_id}|${l.expiry_date}|${l.threshold}`));

    for (const r of rows) {
      const cert = certificateOf(r, kind);
      if (!cert.expiry_date) continue;
      const days = daysUntil(cert.expiry_date, today);
      const level = levelFor(days);
      if (level === null) continue;
      if (sentKeys.has(`${r.id}|${cert.expiry_date}|${level}`)) continue;

      let link = cert.url;
      // The service client ignores RLS, so check the owner of the file here.
      if (!link && cert.path && isOwnPath(cert.path, r.user_id)) {
        const { data } = await supabase.storage
          .from('certificates')
          .createSignedUrl(cert.path, 60 * 60 * 24 * 7);
        link = data?.signedUrl ?? null;
      }
      const list = byUser.get(r.user_id) ?? [];
      list.push({
        id: r.id,
        user_id: r.user_id,
        kind,
        name: r.name,
        address: r.address,
        expiry_date: cert.expiry_date,
        days,
        level,
        link,
      });
      byUser.set(r.user_id, list);
    }
  }

  if (byUser.size === 0 && checkErrors.length === 0) {
    return NextResponse.json({ today, sent: 0, message: 'Nothing due, or all reminders already sent.' });
  }

  const appUrl = process.env.APP_URL;
  const results: Record<string, unknown>[] = [];

  for (const [userId, items] of byUser) {
    items.sort((a, b) => a.days - b.days);

    const { data: userData } = await supabase.auth.admin.getUserById(userId);
    const to = userData?.user?.email ?? null;
    const email = buildEmail(items, appUrl);
    const summary = items.map(({ kind, name, expiry_date, days, level }) => ({ kind, name, expiry_date, days, level }));

    const { data: subs } = await supabase
      .from('push_subscriptions')
      .select('endpoint, p256dh, auth')
      .eq('user_id', userId);

    if (preview) {
      results.push({ to, devices: subs?.length ?? 0, subject: email.subject, items: summary });
      continue;
    }

    // Email
    const emailError = to ? await sendEmail(to, email) : 'account has no email address';

    // Push
    let pushSent = 0;
    let pushErrors: string[] = [];
    if (subs?.length && pushConfigured()) {
      const t = pushText(items);
      const res = await sendPush(subs, { ...t, url: appUrl || '/', tag: 'eicr-reminder' });
      pushSent = res.sent;
      pushErrors = res.errors;
      if (res.gone.length) await supabase.from('push_subscriptions').delete().in('endpoint', res.gone);
    }

    // Record the reminders only if at least one channel reached the person,
    // so a failed send is tried again tomorrow.
    const logErrors: string[] = [];
    if (!emailError || pushSent > 0) {
      for (const kind of KINDS) {
        const sent = items.filter((i) => i.kind === kind);
        if (sent.length === 0) continue;
        const { error: insErr } = await supabase.from(CERTIFICATES[kind].logTable).upsert(
          sent.map((i) => ({ property_id: i.id, expiry_date: i.expiry_date, threshold: i.level })),
          { onConflict: 'property_id,expiry_date,threshold', ignoreDuplicates: true },
        );
        if (insErr) logErrors.push(`${kind}: ${insErr.message}`);
      }
    }

    results.push({
      to,
      emailSent: !emailError,
      emailError,
      pushSent,
      pushErrors,
      logErrors,
      items: summary,
    });
  }

  return NextResponse.json({ today, preview, checkErrors, accounts: results }, { status: checkErrors.length ? 500 : 200 });
}
