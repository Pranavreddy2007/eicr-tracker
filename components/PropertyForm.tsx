'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { CertificateKind, Property } from '@/lib/types';
import { addYears } from '@/lib/dates';
import { CERTIFICATES, EPC_RATINGS, KINDS, certificateOf, ratingBelowMinimum } from '@/lib/certificates';

type Props = {
  /** The certificate that this form edits. Name, address and notes are shared. */
  kind: CertificateKind;
  initial: Property | null;
  userId: string;
  pdfUrl?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const MAX_PDF_BYTES = 10 * 1024 * 1024;

const TEXT: Record<
  CertificateKind,
  {
    addIntro: string;
    editIntro: string;
    dates: string;
    issued: string;
    due: string;
    /** Text of the "set the date myself" box. For a type with no automatic date, a hint under the dates. */
    manual: string;
    document: string;
    link: string;
    notes: string;
  }
> = {
  eicr: {
    addIntro: 'Enter the details from the latest EICR.',
    editIntro: 'Update the EICR details or upload a new report.',
    dates: 'Electrical inspection dates',
    issued: 'Date of inspection',
    due: 'Next inspection due',
    manual:
      'Set the due date myself. Leave this off to use five years from the inspection, which is the usual period for rented homes.',
    document: 'Certificate',
    link: 'Link to the report',
    notes: 'Electrician, any C2 items to fix, tenant access…',
  },
  gas: {
    addIntro: 'Enter the details from the latest gas safety record (CP12).',
    editIntro: 'Update the gas safety details or upload a new record.',
    dates: 'Gas safety check dates',
    issued: 'Date of gas check',
    due: 'Next gas check due',
    manual:
      'Set the due date myself. Leave this off to use one year from the check. Turn it on if the check was done early and you kept the old due date.',
    document: 'Certificate',
    link: 'Link to the record',
    notes: 'Gas engineer, appliances, tenant access…',
  },
  tenancy: {
    addIntro: 'Enter the details from the tenancy agreement.',
    editIntro: 'Update the tenancy details or upload a new agreement.',
    dates: 'Tenancy dates',
    issued: 'Start date',
    due: 'End date (optional)',
    manual:
      'Leave the end date empty for a rolling tenancy. Since 1 May 2026, tenancies in England have no fixed end date. Add one only if the tenancy is due to end, for example after notice.',
    document: 'Tenancy agreement',
    link: 'Link to the agreement',
    notes: 'Tenant names, rent, deposit scheme…',
  },
  epc: {
    addIntro: 'Enter the details from the Energy Performance Certificate.',
    editIntro: 'Update the EPC details or upload a new certificate.',
    dates: 'EPC dates',
    issued: 'Date of assessment',
    due: 'Valid until',
    manual: 'Set the date myself. Leave this off to use ten years from the assessment, which is how long an EPC lasts.',
    document: 'Certificate',
    link: 'Link to the certificate',
    notes: 'Assessor, recommended improvements, exemption…',
  },
};

function safeFileName(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 60) || 'certificate';
  return `${base}.pdf`;
}

export default function PropertyForm({ kind, initial, userId, pdfUrl, onClose, onSaved }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const isNew = !initial;
  const { years, columns } = CERTIFICATES[kind];
  const text = TEXT[kind];
  const saved = initial ? certificateOf(initial, kind) : null;

  const [name, setName] = useState(initial?.name ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [issue, setIssue] = useState(saved?.issue_date ?? '');
  const [expiry, setExpiry] = useState(saved?.expiry_date ?? '');
  const [manualExpiry, setManualExpiry] = useState(
    years === null ||
      !!(saved?.expiry_date && (!saved.issue_date || saved.expiry_date !== addYears(saved.issue_date, years))),
  );
  const [rating, setRating] = useState(initial?.epc_rating ?? '');
  const [url, setUrl] = useState(saved?.url ?? '');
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
    if (!manualExpiry && years !== null) setExpiry(v ? addYears(v, years) : '');
  }

  function onManualToggle(on: boolean) {
    setManualExpiry(on);
    if (!on && years !== null) setExpiry(issue ? addYears(issue, years) : '');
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
      return setError('The link must start with https://');
    }
    if (issue && expiry && expiry < issue) {
      return setError(`The ${text.due.replace(' (optional)', '').toLowerCase()} cannot be before the ${text.issued.toLowerCase()}.`);
    }

    setSaving(true);
    const id = initial?.id ?? crypto.randomUUID();
    const oldPath = saved?.path ?? null;

    try {
      const row = {
        name: name.trim(),
        address: address.trim() || null,
        notes: notes.trim() || null,
        [columns.issue]: issue || null,
        [columns.expiry]: expiry || (issue && years !== null ? addYears(issue, years) : null),
        [columns.url]: trimmedUrl || null,
        ...(kind === 'epc' ? { epc_rating: rating || null } : {}),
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
        const { error } = await supabase.from('properties').update({ [columns.path]: path }).eq('id', id);
        if (error) throw error;
        if (oldPath) await supabase.storage.from('certificates').remove([oldPath]);
      } else if (removePdf && oldPath) {
        const { error } = await supabase.from('properties').update({ [columns.path]: null }).eq('id', id);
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
    if (
      !window.confirm(
        `Delete "${initial.name}"? This deletes the property and all its documents: EICR, gas safety, tenancy and EPC. This cannot be undone.`,
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    const { error } = await supabase.from('properties').delete().eq('id', initial.id);
    if (error) {
      setError(error.message);
      setSaving(false);
      return;
    }
    const paths = KINDS.map((k) => certificateOf(initial, k).path).filter((p): p is string => !!p);
    if (paths.length) await supabase.storage.from('certificates').remove(paths);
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
          <p>{isNew ? text.addIntro : text.editIntro}</p>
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
            <h3>{text.dates}</h3>
            <div className="two-col">
              <div className="field">
                <label htmlFor="issue">{text.issued}</label>
                <input id="issue" type="date" value={issue} onChange={(e) => onIssueChange(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="expiry">{text.due}</label>
                <input
                  id="expiry"
                  type="date"
                  value={expiry}
                  disabled={!manualExpiry}
                  onChange={(e) => setExpiry(e.target.value)}
                />
              </div>
            </div>
            {years === null ? (
              <p className="hint" style={{ margin: '-6px 0 20px' }}>{text.manual}</p>
            ) : (
              <label className="check">
                <input type="checkbox" checked={manualExpiry} onChange={(e) => onManualToggle(e.target.checked)} />
                <span>{text.manual}</span>
              </label>
            )}
            {kind === 'epc' && (
              <div className="field">
                <label htmlFor="rating">
                  Energy rating <span className="opt">(optional)</span>
                </label>
                <select id="rating" value={rating} onChange={(e) => setRating(e.target.value)}>
                  <option value="">Not entered</option>
                  {EPC_RATINGS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                {ratingBelowMinimum(rating) && (
                  <p className="hint" style={{ color: 'var(--bad-text)' }}>
                    A home rated F or G cannot be let without a registered exemption. The minimum is E.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="dialog-section">
            <h3>{text.document}</h3>
            <div className="field">
              <label htmlFor="url">
                {text.link} <span className="opt">(optional)</span>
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
              {saved?.path && !removePdf && !file && (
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
                placeholder={text.notes}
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
