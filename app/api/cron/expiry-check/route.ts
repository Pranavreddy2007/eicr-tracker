import { NextResponse, type NextRequest } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { addDays, daysLabel, daysUntil, formatDate, todayISO } from '@/lib/dates';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Daily check, started by Vercel Cron (see vercel.json).
 *
 * Reminder levels: 60 days, 30 days, 7 days, and "expired" (0).
 * Each property gets each level ONE time per expiry date (see table reminder_log).
 * If a daily run is missed, the next run still sends the reminder, because the
 * check is "days left <= level", not "days left == level".
 * When you renew an EICR (new expiry date), the reminders start again.
 *
 * Test without sending email:
 *   curl -H "Authorization: Bearer $CRON_SECRET" "https://YOUR-APP/api/cron/expiry-check?preview=1"
 */

const LEVELS = [0, 7, 30, 60]; // smallest first

type Row = {
  id: string;
  name: string;
  address: string | null;
  expiry_date: string;
  certificate_url: string | null;
  certificate_path: string | null;
};

type Item = Row & { days: number; level: number; link: string | null };

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function levelFor(days: number): number | null {
  for (const level of LEVELS) if (days <= level) return level;
  return null;
}

function levelText(level: number): string {
  return level === 0 ? 'EXPIRED' : `${level}-day reminder`;
}

function buildEmail(items: Item[], appUrl: string | undefined) {
  const expired = items.filter((i) => i.level === 0).length;
  const subject =
    expired > 0
      ? `⚠️ ${expired} EICR expired — ${items.length} property reminder(s)`
      : `EICR reminder: ${items.length} certificate(s) expiring soon`;

  const rows = items
    .map((i) => {
      const colour = i.days <= 0 ? '#991B1B' : '#9A3412';
      const link = i.link
        ? `<a href="${escapeHtml(i.link)}" style="color:#0F3D3E">Open certificate</a>`
        : '<span style="color:#6b7280">No certificate link</span>';
      return `
        <tr>
          <td style="padding:12px;border-bottom:1px solid #E4E2DC">
            <strong>${escapeHtml(i.name)}</strong><br/>
            <span style="color:#6b7280;white-space:pre-line">${escapeHtml(i.address ?? '')}</span>
          </td>
          <td style="padding:12px;border-bottom:1px solid #E4E2DC;white-space:nowrap">
            ${formatDate(i.expiry_date)}<br/>
            <strong style="color:${colour}">${daysLabel(i.days)}</strong><br/>
            <span style="color:#6b7280;font-size:12px">${levelText(i.level)}</span>
          </td>
          <td style="padding:12px;border-bottom:1px solid #E4E2DC">${link}</td>
        </tr>`;
    })
    .join('');

  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:640px;margin:0 auto;color:#18191B">
      <h2 style="margin:0 0 8px;color:#0F3D3E">EICR expiry reminder</h2>
      <p style="margin:0 0 16px;color:#374151">These properties need a new electrical inspection soon:</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <thead>
          <tr style="text-align:left;background:#F1EFEA">
            <th style="padding:10px 12px">Property</th>
            <th style="padding:10px 12px">Expiry</th>
            <th style="padding:10px 12px">Certificate</th>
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
        `  Expiry: ${formatDate(i.expiry_date)} (${daysLabel(i.days)}, ${levelText(i.level)})\n` +
        `  Certificate: ${i.link ?? 'no link'}`,
    )
    .join('\n\n');

  return { subject, html, text: `EICR expiry reminder\n\n${text}\n` };
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const preview = request.nextUrl.searchParams.get('preview') === '1';
  const supabase = createServiceClient();
  const today = todayISO();

  const { data: props, error } = await supabase
    .from('properties')
    .select('id, name, address, expiry_date, certificate_url, certificate_path')
    .not('expiry_date', 'is', null)
    .lte('expiry_date', addDays(today, Math.max(...LEVELS)));
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (props ?? []) as Row[];
  if (rows.length === 0) return NextResponse.json({ today, sent: 0, message: 'Nothing due.' });

  const { data: logs, error: logErr } = await supabase
    .from('reminder_log')
    .select('property_id, expiry_date, threshold')
    .in('property_id', rows.map((r) => r.id));
  if (logErr) return NextResponse.json({ error: logErr.message }, { status: 500 });

  const sentKeys = new Set((logs ?? []).map((l) => `${l.property_id}|${l.expiry_date}|${l.threshold}`));

  const items: Item[] = [];
  for (const r of rows) {
    const days = daysUntil(r.expiry_date, today);
    const level = levelFor(days);
    if (level === null) continue;
    if (sentKeys.has(`${r.id}|${r.expiry_date}|${level}`)) continue;

    let link = r.certificate_url;
    if (!link && r.certificate_path) {
      const { data } = await supabase.storage
        .from('certificates')
        .createSignedUrl(r.certificate_path, 60 * 60 * 24 * 7);
      link = data?.signedUrl ?? null;
    }
    items.push({ ...r, days, level, link });
  }

  items.sort((a, b) => a.days - b.days);

  if (items.length === 0) return NextResponse.json({ today, sent: 0, message: 'All reminders already sent.' });

  const email = buildEmail(items, process.env.APP_URL);

  if (preview) {
    return NextResponse.json({
      today,
      preview: true,
      subject: email.subject,
      items: items.map(({ name, expiry_date, days, level }) => ({ name, expiry_date, days, level })),
    });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.ALERT_EMAIL;
  if (!apiKey || !to) {
    return NextResponse.json({ error: 'RESEND_API_KEY or ALERT_EMAIL is not set' }, { status: 500 });
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || 'EICR Tracker <onboarding@resend.dev>',
      to: to.split(',').map((s) => s.trim()).filter(Boolean),
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    return NextResponse.json({ error: `Resend error ${res.status}: ${body}` }, { status: 502 });
  }

  // Record the reminders only after the email was accepted, so a failed send is tried again tomorrow.
  const { error: insErr } = await supabase.from('reminder_log').upsert(
    items.map((i) => ({ property_id: i.id, expiry_date: i.expiry_date, threshold: i.level })),
    { onConflict: 'property_id,expiry_date,threshold', ignoreDuplicates: true },
  );

  return NextResponse.json({
    today,
    sent: items.length,
    logError: insErr?.message ?? null,
    items: items.map(({ name, days, level }) => ({ name, days, level })),
  });
}
