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
  created_at?: string;
  updated_at?: string;
};

export type Status = 'valid' | 'due' | 'expired' | 'none';
