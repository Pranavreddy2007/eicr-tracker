import type { CertificateKind, Property, Status } from './types';
import { daysUntil, statusFor } from './dates';

/** The fields that hold one document. Each type uses its own columns of the same property row. */
export type Certificate = {
  issue_date: string | null;
  expiry_date: string | null;
  url: string | null;
  path: string | null;
};

type Column = keyof Property;

type KindConfig = {
  /** Text on the view switch. */
  tab: string;
  /** Use in a sentence: "the EICR expires in 7 days". */
  noun: string;
  /**
   * Usual period in years. Keep the same as the trigger in supabase/schema.sql.
   * null: no automatic end date (a tenancy in England has no fixed end since 1 May 2026).
   */
  years: number | null;
  /** "expires" or "ends", and the past form. */
  verb: { present: string; past: string };
  /** Text of each status badge. `open` is a record with a start date and no end date. */
  status: { valid: string; due: string; expired: string; none: string; open?: string };
  /** Text of the summary band. */
  summary: { expired: string; dueLong: string; dueShort: string; valid: string };
  columns: { issue: Column; expiry: Column; url: Column; path: Column };
  /** Table that records which reminders were sent. */
  logTable: 'reminder_log' | 'gas_reminder_log' | 'epc_reminder_log' | 'tenancy_reminder_log';
};

export const KINDS: readonly CertificateKind[] = ['eicr', 'gas', 'tenancy', 'epc'];

const EXPIRES = { present: 'expires', past: 'expired' };
const CERT_STATUS = { valid: 'Valid', due: 'Due soon', expired: 'Expired' };
const CERT_SUMMARY = { expired: 'Expired', dueLong: 'Due within 60 days', dueShort: 'Due soon', valid: 'Valid' };

export const CERTIFICATES: Record<CertificateKind, KindConfig> = {
  eicr: {
    tab: 'Electrical (EICR)',
    noun: 'EICR',
    years: 5,
    verb: EXPIRES,
    status: { ...CERT_STATUS, none: 'No report yet' },
    summary: CERT_SUMMARY,
    columns: { issue: 'issue_date', expiry: 'expiry_date', url: 'certificate_url', path: 'certificate_path' },
    logTable: 'reminder_log',
  },
  gas: {
    tab: 'Gas safety',
    noun: 'gas safety certificate',
    years: 1,
    verb: EXPIRES,
    status: { ...CERT_STATUS, none: 'No record yet' },
    summary: CERT_SUMMARY,
    columns: {
      issue: 'gas_issue_date',
      expiry: 'gas_expiry_date',
      url: 'gas_certificate_url',
      path: 'gas_certificate_path',
    },
    logTable: 'gas_reminder_log',
  },
  tenancy: {
    tab: 'Tenancy',
    noun: 'tenancy',
    years: null,
    verb: { present: 'ends', past: 'ended' },
    status: { valid: 'Active', due: 'Ends soon', expired: 'Ended', none: 'No agreement yet', open: 'Rolling' },
    summary: { expired: 'Ended', dueLong: 'Ending within 60 days', dueShort: 'Ending soon', valid: 'Active' },
    columns: {
      issue: 'tenancy_start_date',
      expiry: 'tenancy_end_date',
      url: 'tenancy_document_url',
      path: 'tenancy_document_path',
    },
    logTable: 'tenancy_reminder_log',
  },
  epc: {
    tab: 'EPC',
    noun: 'EPC',
    years: 10,
    verb: EXPIRES,
    status: { ...CERT_STATUS, none: 'No EPC yet' },
    summary: CERT_SUMMARY,
    columns: {
      issue: 'epc_issue_date',
      expiry: 'epc_expiry_date',
      url: 'epc_certificate_url',
      path: 'epc_certificate_path',
    },
    logTable: 'epc_reminder_log',
  },
};

export const EPC_RATINGS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;

/** A home with an EPC rating of F or G cannot be let in England and Wales without a registered exemption. */
export function ratingBelowMinimum(rating: string | null | undefined): boolean {
  return rating === 'F' || rating === 'G';
}

export function certificateOf(p: Property, kind: CertificateKind): Certificate {
  const c = CERTIFICATES[kind].columns;
  const read = (k: Column) => (p[k] as string | null | undefined) ?? null;
  return { issue_date: read(c.issue), expiry_date: read(c.expiry), url: read(c.url), path: read(c.path) };
}

/** Status of one document. A record with a start date and no end date counts as valid. */
export function statusOf(cert: Certificate, today: string): Status {
  if (!cert.expiry_date && cert.issue_date) return 'valid';
  return statusFor(cert.expiry_date, today);
}

export function statusText(kind: CertificateKind, cert: Certificate, today: string): string {
  const s = CERTIFICATES[kind].status;
  const status = statusOf(cert, today);
  if (status === 'valid' && !cert.expiry_date && s.open) return s.open;
  return s[status];
}

/** "expires in 20 days", "ends today", "expired 3 days ago" */
export function whenText(kind: CertificateKind, days: number): string {
  const { present, past } = CERTIFICATES[kind].verb;
  if (days < 0) return `${past} ${-days} ${-days === 1 ? 'day' : 'days'} ago`;
  if (days === 0) return `${present} today`;
  return `${present} in ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function daysLeft(cert: Certificate, today: string): number | null {
  return cert.expiry_date ? daysUntil(cert.expiry_date, today) : null;
}

/** Uploaded PDFs are stored as <user_id>/<property_id>/<file>.pdf */
export function isOwnPath(path: string, userId: string): boolean {
  return path.startsWith(`${userId}/`) && !path.split('/').includes('..');
}
