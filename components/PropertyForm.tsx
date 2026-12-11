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
    if (!name.trim()) return setError('Please give the property a name.');
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      return setError('The certificate link must start with https://');
    }
    if (issue && expiry && expiry < issue) return setError('The due date cannot be before the inspection date.');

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
        if (upErr) throw new Error(`The details were saved, but the PDF did not upload: ${upErr.message}`);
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
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form className="dialog" onSubmit={save} role="dialog" aria-modal="true" aria-labelledby="form-title">
        <div className="dialog-head">
          <h2 id="form-title">{isNew ? 'Add a property' : 'Edit property'}</h2>
          <p>{isNew ? 'Enter the details from the latest EICR.' : 'Update the details or upload a new report.'}</p>
        </div>

        <div className="dialog-body">
          {error && <div className="notice error" role="alert">{error}</div>}

          <div className="field">
            <label htmlFor="name">Property name</label>
            <input
              id="name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="For example, Flat 2, Oak House"
            />
          </div>

          <div className="field">
            <label htmlFor="address">
              Address and postcode <span className="opt">(optional)</span>
            </label>
            <textarea id="address" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>

          <div className="dialog-section">
            <h3>Inspection dates</h3>
            <div className="two-col">
              <div className="field">
                <label htmlFor="issue">Date of inspection</label>
                <input id="issue" type="date" value={issue} onChange={(e) => onIssueChange(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="expiry">Next inspection due</label>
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
              <span>
                Set the due date myself. Leave this off to use five years from the inspection, which is the usual
                period for rented homes.
              </span>
            </label>
          </div>

          <div className="dialog-section">
            <h3>Certificate</h3>
            <div className="field">
              <label htmlFor="url">
                Link to the report <span className="opt">(optional)</span>
              </label>
              <input
                id="url"
                type="url"
                inputMode="url"
                placeholder="https://drive.google.com/…"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <p className="hint">A Google Drive, Dropbox or OneDrive link to the PDF.</p>
            </div>

            <div className="field">
              <label htmlFor="pdf">
                Or upload the PDF <span className="opt">(up to 10 MB)</span>
              </label>
              {initial?.certificate_path && !removePdf && !file && (
                <div className="file-row">
                  <span className="name">A PDF is saved for this property</span>
                  <span style={{ display: 'flex', gap: 14 }}>
                    {pdfUrl && (
                      <a className="cert-link" href={pdfUrl} target="_blank" rel="noopener noreferrer">
                        View
                      </a>
                    )}
                    <button type="button" className="text-btn" style={{ color: 'var(--bad-text)' }} onClick={() => setRemovePdf(true)}>
                      Remove
                    </button>
                  </span>
                </div>
              )}
              {removePdf && (
                <div className="file-row">
                  <span className="name">The saved PDF will be removed when you save.</span>
                  <button type="button" className="text-btn" onClick={() => setRemovePdf(false)}>
                    Undo
                  </button>
                </div>
              )}
              <input
                id="pdf"
                className="file-input"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
              />
              {file && <p className="hint">Ready to upload: {file.name}</p>}
            </div>
          </div>

          <div className="dialog-section">
            <div className="field">
              <label htmlFor="notes">
                Notes <span className="opt">(optional)</span>
              </label>
              <textarea
                id="notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Electrician, any C2 items to fix, tenant access…"
              />
            </div>
          </div>
        </div>

        <div className="dialog-foot">
          {!isNew && (
            <button className="btn danger" type="button" onClick={remove} disabled={saving}>
              Delete
            </button>
          )}
          <span className="spacer" />
          <button className="btn" type="button" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="btn primary" type="submit" disabled={saving}>
            {saving ? 'Saving…' : isNew ? 'Add property' : 'Save changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
