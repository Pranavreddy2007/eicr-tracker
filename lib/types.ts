/**
 * 'eicr' = electrical report, 'gas' = landlord gas safety record (CP12),
 * 'tenancy' = tenancy agreement, 'epc' = energy performance certificate.
 */
export type CertificateKind = 'eicr' | 'gas' | 'tenancy' | 'epc';

export type Property = {
  id: string;
  user_id?: string;
  name: string;
  address: string | null;
  notes: string | null;
  issue_date: string | null; // YYYY-MM-DD
  expiry_date: string | null; // YYYY-MM-DD
  certificate_url: string | null;
  certificate_path: string | null;
  gas_issue_date?: string | null; // YYYY-MM-DD
  gas_expiry_date?: string | null; // YYYY-MM-DD
  gas_certificate_url?: string | null;
  gas_certificate_path?: string | null;
  tenancy_start_date?: string | null; // YYYY-MM-DD
  tenancy_end_date?: string | null; // YYYY-MM-DD, empty for a rolling tenancy
  tenancy_document_url?: string | null;
  tenancy_document_path?: string | null;
  epc_issue_date?: string | null; // YYYY-MM-DD
  epc_expiry_date?: string | null; // YYYY-MM-DD
  epc_certificate_url?: string | null;
  epc_certificate_path?: string | null;
  epc_rating?: string | null; // A to G
  created_at?: string;
  updated_at?: string;
};

export type Status = 'valid' | 'due' | 'expired' | 'none';
