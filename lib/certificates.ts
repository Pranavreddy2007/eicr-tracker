import type { CertificateKind, Property } from './types';

/** The fields that hold one certificate. EICR and gas use different columns of the same property. */
export type Certificate = {
  issue_date: string | null;
  expiry_date: string | null;
  url: string | null;
  path: string | null;
};

type KindConfig = {
  /** Text on the view switch. */
  tab: string;
  /** Use in a sentence: "the EICR expires in 7 days". */
  noun: string;
  /** Usual period in years. Keep the same as the trigger in supabase/schema.sql. */
  years: number;
  noRecord: string;
  columns: {
    issue: 'issue_date' | 'gas_issue_date';
    expiry: 'expiry_date' | 'gas_expiry_date';
    url: 'certificate_url' | 'gas_certificate_url';
    path: 'certificate_path' | 'gas_certificate_path';
  };
  /** Table that records which reminders were sent. */
  logTable: 'reminder_log' | 'gas_reminder_log';
};

export const KINDS: readonly CertificateKind[] = ['eicr', 'gas'];

export const CERTIFICATES: Record<CertificateKind, KindConfig> = {
  eicr: {
    tab: 'Electrical (EICR)',
    noun: 'EICR',
    years: 5,
    noRecord: 'No report yet',
    columns: { issue: 'issue_date', expiry: 'expiry_date', url: 'certificate_url', path: 'certificate_path' },
    logTable: 'reminder_log',
  },
  gas: {
    tab: 'Gas safety',
    noun: 'gas safety certificate',
    years: 1,
    noRecord: 'No record yet',
    columns: {
      issue: 'gas_issue_date',
      expiry: 'gas_expiry_date',
      url: 'gas_certificate_url',
      path: 'gas_certificate_path',
    },
    logTable: 'gas_reminder_log',
  },
};

export function certificateOf(p: Property, kind: CertificateKind): Certificate {
  const c = CERTIFICATES[kind].columns;
  return {
    issue_date: p[c.issue] ?? null,
    expiry_date: p[c.expiry] ?? null,
    url: p[c.url] ?? null,
    path: p[c.path] ?? null,
  };
}

/** Uploaded PDFs are stored as <user_id>/<property_id>/<file>.pdf */
export function isOwnPath(path: string, userId: string): boolean {
  return path.startsWith(`${userId}/`) && !path.split('/').includes('..');
}
