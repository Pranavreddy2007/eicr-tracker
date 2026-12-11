import type { Status } from './types';

export const DUE_SOON_DAYS = 60;
const TZ = 'Europe/London';
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date in UK time, as YYYY-MM-DD. */
export function todayISO(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function toUTC(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function isISODate(v: string): boolean {
  if (!ISO_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Add whole years. 29 Feb goes to 28 Feb (same as PostgreSQL). */
export function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return new Date(toUTC(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

/** Days from today to the date. Negative = in the past. */
export function daysUntil(iso: string, today: string = todayISO()): number {
  return Math.round((toUTC(iso) - toUTC(today)) / 86_400_000);
}

export function statusFor(expiry: string | null, today: string = todayISO()): Status {
  if (!expiry) return 'none';
  const days = daysUntil(expiry, today);
  if (days < 0) return 'expired';
  if (days <= DUE_SOON_DAYS) return 'due';
  return 'valid';
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(toUTC(iso)));
}

export function daysLabel(days: number): string {
  if (days === 0) return 'Expires today';
  if (days === 1) return '1 day left';
  if (days > 1) return `${days} days left`;
  if (days === -1) return 'Expired 1 day ago';
  return `Expired ${-days} days ago`;
}

/** Accepts YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY (Excel in the UK often changes the format). */
export function normaliseDate(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  if (isISODate(v)) return v;
  const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (isISODate(iso)) return iso;
  }
  throw new Error(`"${v}" is not a valid date (use YYYY-MM-DD or DD/MM/YYYY)`);
}
