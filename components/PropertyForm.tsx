'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { Property } from '@/lib/types';
import { addYears } from '@/lib/dates';

type Props = {
  initial: Property | null;
  userId: string;
  pdfUrl?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const EICR_YEARS = 5;

function safeFileName(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60) || 'certificate';
  return `${base}.pdf`;
}

export default function PropertyForm({ initial, userId, pdfUrl, onClose, onSaved }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const isNew = !initial;

  const [name, setName] = useState(initial?.name ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [issue, setIssue] = useState(initial?.issue_date ?? '');
  const [expiry, setExpiry] = useState(initial?.expiry_date ?? '');
  const [manualExpiry, setManualExpiry] = useState(
    !!(initial?.expiry_date && (!initial.issue_date || initial.expiry_date !== addYears(initial.issue_date, EICR_YEARS))),
  );
  const [url, setUrl] = useState(initial?.certificate_url ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [removePdf, setRemovePdf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Stop the page behind the sheet from scrolling.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function onIssueChange(v: string) {
    setIssue(v);
    if (!manualExpiry) setExpiry(v ? addYears(v, EICR_YEARS) : '');
  }

  function onManualToggle(on: boolean) {
    setManualExpiry(on);
    if (!on) setExpiry(issue ? addYears(issue, EICR_YEARS) : '');
  }

  function onFileChange(f: File | null) {
    setError(null);
    if (f && f.type && f.type !== 'application/pdf') {
      setError('Please choose a PDF file.');
      return;
    }
    if (f && f.size > MAX_PDF_BYTES) {
      setError('The PDF is too large. The limit is 10 MB.');
      return;
    }
    setFile(f);
    if (f) setRemovePdf(false);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedUrl = url.trim();
    if (!name.trim()) return setError('Please enter a property name.');
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      return setError('The certificate link must start with https://');
    }
    if (issue && expiry && expiry < issue) return setError('The expiry date is before the issue date.');

    setSaving(true);
    const id = initial?.id ?? crypto.randomUUID();
    const oldPath = initial?.certificate_path ?? null;

    try {
      const row = {
        name: name.trim(),
        address: address.trim() || null,
        notes: notes.trim() || null,
        issue_date: issue || null,
        expiry_date: expiry || (issue ? addYears(issue, EICR_YEARS) : null),
        certificate_url: trimmedUrl || null,
      };

      if (isNew) {
        const { error } = await supabase.from('properties').insert({ id, ...row });
        if (error) throw error;
      } else {
        const { error } = await supabase.from('properties').update(row).eq('id', id);
        if (error) throw error;
      }

      if (file) {
        const path = `${userId}/${id}/${Date.now()}-${safeFileName(file.name)}`;
        const { error: upErr } = await supabase.storage
          .from('certificates')
          .upload(path, file, { contentType: 'application/pdf', upsert: false });
        if (upErr) throw new Error(`The details were saved, but the PDF upload failed: ${upErr.message}`);
        const { error } = await supabase.from('properties').update({ certificate_path: path }).eq('id', id);
        if (error) throw error;
        if (oldPath) await supabase.storage.from('certificates').remove([oldPath]);
      } else if (removePdf && oldPath) {
        const { error } = await supabase.from('properties').update({ certificate_path: null }).eq('id', id);
        if (error) throw error;
        await supabase.storage.from('certificates').remove([oldPath]);
      }

      onSaved(isNew ? 'Property added.' : 'Changes saved.');
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!initial) return;
    if (!window.confirm(`Delete "${initial.name}"? This cannot be undone.`)) return;
    setSaving(true);
    setError(null);
    const { error } = await supabase.from('properties').delete().eq('id', initial.id);
    if (error) {
      setError(error.message);
      setSaving(false);
      return;
    }
    if (initial.certificate_path) {
      await supabase.storage.from('certificates').remove([initial.certificate_path]);
    }
    onSaved('Property deleted.');
  }

  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="form-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="sheet" onSubmit={save}>
        <h2 id="form-title">{isNew ? 'Add property' : 'Edit property'}</h2>

        {error && <div className="banner error">{error}</div>}

        <div className="field">
          <label htmlFor="name">Property name *</label>
          <input id="name" type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Flat 2, Oak House" />
        </div>

        <div className="field">
          <label htmlFor="address">Address</label>
          <textarea id="address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>

        <div className="row">
          <div className="field">
            <label htmlFor="issue">Issue date</label>
            <input id="issue" type="date" value={issue} onChange={(e) => onIssueChange(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="expiry">Expiry date</label>
            <input
              id="expiry"
              type="date"
              value={expiry}
              disabled={!manualExpiry}
              onChange={(e) => setExpiry(e.target.value)}
            />
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={manualExpiry} onChange={(e) => onManualToggle(e.target.checked)} />
          Set the expiry date manually (default: issue date + 5 years)
        </label>

        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="url">Certificate link (Google Drive, Dropbox…)</label>
          <input
            id="url"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="pdf">Certificate PDF (optional, max 10 MB)</label>
          <div className="file-box">
            {initial?.certificate_path && !removePdf && !file && (
              <div className="row">
                {pdfUrl ? (
                  <a className="btn small" href={pdfUrl} target="_blank" rel="noopener noreferrer">
                    📄 View current PDF
                  </a>
                ) : (
                  <span className="hint">A PDF is stored.</span>
                )}
                <button type="button" className="btn small danger" onClick={() => setRemovePdf(true)}>
                  Remove PDF
                </button>
              </div>
            )}
            {removePdf && (
              <div className="hint">
                The stored PDF will be removed when you save.{' '}
                <button type="button" className="btn small ghost" onClick={() => setRemovePdf(false)}>
                  Undo
                </button>
              </div>
            )}
            <input
              id="pdf"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
            />
            {file && <div className="hint">New file: {file.name}</div>}
          </div>
        </div>

        <div className="field">
          <label htmlFor="notes">Notes</label>
          <textarea
            id="notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Electrician, C2 items, tenant access…"
          />
        </div>

        <div className="sheet-actions">
          <button className="btn primary block" type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button className="btn block" type="button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          {!isNew && (
            <button className="btn danger block" type="button" onClick={remove} disabled={saving}>
              Delete property
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
