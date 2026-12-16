import type { Property } from './types';
import { normaliseDate } from './dates';

export const CSV_COLUMNS = [
  'id',
  'name',
  'address',
  'notes',
  'issue_date',
  'expiry_date',
  'certificate_url',
  'certificate_path',
  'gas_issue_date',
  'gas_expiry_date',
  'gas_certificate_url',
  'gas_certificate_path',
] as const;

type Column = (typeof CSV_COLUMNS)[number];

// Cells that start with these characters can run as formulas in Excel.
// We add a leading apostrophe on export and remove it on import.
const FORMULA_START = /^[=+\-@\t\r]/;

function escapeCell(value: string | null | undefined): string {
  let v = value ?? '';
  if (FORMULA_START.test(v)) v = `'${v}`;
  if (/[",\r\n]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function toCSV(rows: Property[]): string {
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows) {
    lines.push(CSV_COLUMNS.map((c) => escapeCell(r[c] as string | null)).join(','));
  }
  // BOM so that Excel opens UTF-8 correctly (for example £ and accents).
  return '﻿' + lines.join('\r\n') + '\r\n';
}

/** RFC 4180 CSV parser: quotes, escaped quotes, commas and new lines in cells. */
export function parseCSV(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ImportRow = Omit<Property, 'user_id' | 'created_at' | 'updated_at' | 'id'> & {
  id?: string;
};

export function parseImport(text: string): { rows: ImportRow[]; errors: string[] } {
  const table = parseCSV(text);
  if (table.length === 0) return { rows: [], errors: ['The file is empty.'] };

  const header = table[0].map((h) => h.trim().toLowerCase());
  const idx = (c: Column) => header.indexOf(c);
  if (idx('name') === -1) {
    return { rows: [], errors: ['The file must have a "name" column. Use a file from "Export CSV" as a template.'] };
  }

  const rows: ImportRow[] = [];
  const errors: string[] = [];

  table.slice(1).forEach((cells, n) => {
    const line = n + 2;
    const get = (c: Column): string | null => {
      const i = idx(c);
      if (i === -1) return null;
      let v = (cells[i] ?? '').trim();
      if (v.startsWith("'") && FORMULA_START.test(v.slice(1))) v = v.slice(1);
      return v === '' ? null : v;
    };

    try {
      const name = get('name');
      if (!name) throw new Error('name is empty');
      const id = get('id');
      const url = get('certificate_url');
      if (url && !/^https?:\/\//i.test(url)) throw new Error('certificate_url must start with http:// or https://');

      const row: ImportRow = {
        name,
        address: get('address'),
        notes: get('notes'),
        issue_date: normaliseDate(get('issue_date') ?? ''),
        expiry_date: normaliseDate(get('expiry_date') ?? ''),
        certificate_url: url,
        certificate_path: get('certificate_path'),
      };
      // Add the gas fields only if the file has those columns. Otherwise an import
      // of an older backup would delete the gas details of existing properties.
      if (idx('gas_issue_date') !== -1) row.gas_issue_date = normaliseDate(get('gas_issue_date') ?? '');
      if (idx('gas_expiry_date') !== -1) row.gas_expiry_date = normaliseDate(get('gas_expiry_date') ?? '');
      if (idx('gas_certificate_url') !== -1) {
        const gasUrl = get('gas_certificate_url');
        if (gasUrl && !/^https?:\/\//i.test(gasUrl)) {
          throw new Error('gas_certificate_url must start with http:// or https://');
        }
        row.gas_certificate_url = gasUrl;
      }
      if (idx('gas_certificate_path') !== -1) row.gas_certificate_path = get('gas_certificate_path');
      if (id) {
        if (!UUID_RE.test(id)) throw new Error('id is not valid (leave it empty for new properties)');
        row.id = id;
      }
      rows.push(row);
    } catch (e) {
      errors.push(`Row ${line}: ${(e as Error).message}`);
    }
  });

  return { rows, errors };
}
