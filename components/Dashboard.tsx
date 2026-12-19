'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { CertificateKind, Property } from '@/lib/types';
import { CERTIFICATES, KINDS, certificateOf, ratingBelowMinimum, statusOf, statusText, whenText } from '@/lib/certificates';
import { daysLabel, daysUntil, formatDate, todayISO } from '@/lib/dates';
import { parseImport, toCSV } from '@/lib/csv';
import PropertyForm from './PropertyForm';
import Logo from './Logo';
import RemindersPanel from './RemindersPanel';

type Props = {
  userId: string;
  email: string;
  initial: Property[];
  loadError: string | null;
};

const VIEW_TEXT: Record<CertificateKind, { intro: string; empty: string; issued: string; ends: string; document: string }> = {
  eicr: {
    intro: 'Add a property to start tracking its EICR.',
    empty: 'Add each rental with the date on its latest EICR. We work out the expiry and email you before it is due.',
    issued: 'Inspected',
    ends: 'Expires',
    document: 'Certificate',
  },
  gas: {
    intro: 'Add a property to start tracking its gas safety certificate.',
    empty:
      'Add each rental with the date on its latest gas safety record. We work out the expiry and email you before it is due.',
    issued: 'Checked',
    ends: 'Expires',
    document: 'Certificate',
  },
  tenancy: {
    intro: 'Add a property to start tracking its tenancy agreement.',
    empty: 'Add each rental with the start date of its tenancy and a copy of the agreement.',
    issued: 'Started',
    ends: 'Ends',
    document: 'Agreement',
  },
  epc: {
    intro: 'Add a property to start tracking its EPC.',
    empty: 'Add each rental with the date on its EPC. We work out the expiry and email you before it is due.',
    issued: 'Assessed',
    ends: 'Expires',
    document: 'Certificate',
  },
};

/** Short, friendly time-left text. Exact days near the deadline, months and years further out. */
function timeLeft(days: number, kind: CertificateKind): string {
  if (days <= 0) {
    const t = whenText(kind, days);
    return t[0].toUpperCase() + t.slice(1);
  }
  if (days < 90) return daysLabel(days);
  const years = Math.floor(days / 365);
  const months = Math.floor((days - years * 365) / 30.44);
  const parts: string[] = [];
  if (years) parts.push(`${years} ${years === 1 ? 'year' : 'years'}`);
  if (months) parts.push(`${months} ${months === 1 ? 'month' : 'months'}`);
  return `${parts.join(' ')} left`;
}

function compareByExpiry(a: Property, b: Property, kind: CertificateKind): number {
  const x = certificateOf(a, kind).expiry_date;
  const y = certificateOf(b, kind).expiry_date;
  if (x && y) {
    if (x !== y) return x < y ? -1 : 1;
  } else if (x) return -1;
  else if (y) return 1;
  return a.name.localeCompare(b.name);
}

export default function Dashboard({ userId, email, initial, loadError }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const importRef = useRef<HTMLInputElement>(null);

  const [kind, setKind] = useState<CertificateKind>('eicr');
  const [items, setItems] = useState<Property[]>(initial);
  const [error, setError] = useState<string | null>(loadError);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Property | 'new' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  const today = todayISO();

  const reload = useCallback(async () => {
    const { data, error } = await supabase
      .from('properties')
      .select('*')
      .order('expiry_date', { ascending: true, nullsFirst: false });
    if (error) {
      setError(`We could not load your properties: ${error.message}`);
      return;
    }
    setError(null);
    setItems((data ?? []) as Property[]);
  }, [supabase]);

  // Load fresh data when the app comes back to the front (for example, after a switch from another app).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  // Make short-lived private links for uploaded PDFs.
  useEffect(() => {
    const paths = items.flatMap((p) => KINDS.map((k) => certificateOf(p, k).path)).filter((p): p is string => !!p);
    if (paths.length === 0) {
      setSignedUrls({});
      return;
    }
    let cancelled = false;
    supabase.storage
      .from('certificates')
      .createSignedUrls(paths, 60 * 60 * 6)
      .then(({ data }) => {
        if (cancelled || !data) return;
        const map: Record<string, string> = {};
        data.forEach((d) => {
          if (d.path && d.signedUrl) map[d.path] = d.signedUrl;
        });
        setSignedUrls(map);
      });
    return () => {
      cancelled = true;
    };
  }, [items, supabase]);

  const sorted = useMemo(() => [...items].sort((a, b) => compareByExpiry(a, b, kind)), [items, kind]);
  const counts = useMemo(() => {
    const c = { valid: 0, due: 0, expired: 0, none: 0 };
    items.forEach((p) => c[statusOf(certificateOf(p, kind), today)]++);
    return c;
  }, [items, kind, today]);

  /** How many certificates of one type are expired or due soon. Shown on the view switch. */
  function needAttention(k: CertificateKind): number {
    return items.filter((p) => ['due', 'expired'].includes(statusOf(certificateOf(p, k), today))).length;
  }

  function flash(msg: string) {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 5000);
  }

  function exportCsv() {
    const blob = new Blob([toCSV(sorted)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eicr-backup-${today}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setMenuOpen(false);
  }

  async function importCsv(file: File) {
    setMenuOpen(false);
    setError(null);
    const text = await file.text();
    const { rows, errors } = parseImport(text);
    if (errors.length && rows.length === 0) {
      setError(`Nothing was imported.\n${errors.slice(0, 8).join('\n')}`);
      return;
    }
    const withId = rows.filter((r) => r.id);
    const withoutId = rows.filter((r) => !r.id);
    const msg =
      `Import ${rows.length} row(s)?\n\n` +
      `• ${withId.length} row(s) with an id: these are updated, or added if they do not exist.\n` +
      `• ${withoutId.length} row(s) with no id: these are added as new properties.` +
      (errors.length ? `\n\n${errors.length} row(s) have errors and will be skipped.` : '');
    if (!window.confirm(msg)) return;

    setBusy(true);
    try {
      if (withId.length) {
        const { error } = await supabase.from('properties').upsert(withId, { onConflict: 'id' });
        if (error) throw error;
      }
      if (withoutId.length) {
        const { error } = await supabase.from('properties').insert(withoutId);
        if (error) throw error;
      }
      await reload();
      if (errors.length) setError(`Some rows were skipped:\n${errors.slice(0, 8).join('\n')}`);
      flash(`Imported ${rows.length} row(s).`);
    } catch (e) {
      setError(`The import did not finish: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  const count = items.length;
  const view = VIEW_TEXT[kind];
  const labels = CERTIFICATES[kind].summary;

  return (
    <>
      <header className="topnav">
        <div className="container">
          <Logo />
          <nav className="nav-links" aria-label="Account">
            <button className="btn ghost small" onClick={exportCsv} disabled={count === 0}>
              Export CSV
            </button>
            <button className="btn ghost small" onClick={() => importRef.current?.click()} disabled={busy}>
              Import CSV
            </button>
            <span className="divider" aria-hidden="true" />
            <button className="btn ghost small" onClick={signOut} title={email}>
              Sign out
            </button>
          </nav>
          <button
            className="btn small nav-menu-btn"
            aria-expanded={menuOpen}
            aria-controls="nav-sheet"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
        {menuOpen && (
          <div className="nav-sheet" id="nav-sheet">
            <div className="who">Signed in as {email}</div>
            <button className="btn ghost block" onClick={exportCsv} disabled={count === 0}>
              Export CSV backup
            </button>
            <button className="btn ghost block" onClick={() => importRef.current?.click()} disabled={busy}>
              Import from CSV
            </button>
            <button className="btn ghost block" onClick={() => { setMenuOpen(false); reload(); }}>
              Refresh list
            </button>
            <button className="btn ghost block" onClick={signOut}>
              Sign out
            </button>
          </div>
        )}
      </header>

      <input
        ref={importRef}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) importCsv(f);
        }}
      />

      <main className="dash">
        <div className="container">
          <div className="dash-head">
            <div>
              <h1>Your properties</h1>
              <p>
                {count === 0
                  ? view.intro
                  : `${count} ${count === 1 ? 'property' : 'properties'}, soonest expiry first.`}
              </p>
            </div>
            <button className="btn primary" onClick={() => setEditing('new')} disabled={busy}>
              Add property
            </button>
          </div>

          {error && <div className="notice error" role="alert">{error}</div>}
          {notice && <div className="notice ok" role="status">{notice}</div>}

          <div className="views" role="group" aria-label="Certificate type">
            {KINDS.map((k) => {
              const n = needAttention(k);
              return (
                <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)}>
                  {CERTIFICATES[k].tab}
                  {n > 0 && (
                    <span className="count">
                      {n}
                      <span className="sr-only"> expired or due soon</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {count > 0 && (
            <section className="summary" aria-label="Summary">
              <div>
                <div className="num">{counts.expired}</div>
                <div className="lbl"><span className="dot expired" />{labels.expired}</div>
              </div>
              <div>
                <div className="num">{counts.due}</div>
                <div className="lbl">
                  <span className="dot due" />
                  <span className="lbl-long">{labels.dueLong}</span>
                  <span className="lbl-short">{labels.dueShort}</span>
                </div>
              </div>
              <div>
                <div className="num">{counts.valid}</div>
                <div className="lbl"><span className="dot valid" />{labels.valid}</div>
              </div>
            </section>
          )}

          <RemindersPanel email={email} />

          {count === 0 ? (
            <div className="empty">
              <h2>No properties yet</h2>
              <p>{view.empty}</p>
              <button className="btn primary" onClick={() => setEditing('new')}>
                Add your first property
              </button>
            </div>
          ) : (
            <div className="table" role="table" aria-label="Properties">
              <div className="thead" role="row">
                <span role="columnheader">Property</span>
                <span role="columnheader">{view.issued}</span>
                <span role="columnheader">{view.ends}</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">{view.document}</span>
                <span role="columnheader"><span className="sr-only">Actions</span></span>
              </div>

              {sorted.map((p) => {
                const cert = certificateOf(p, kind);
                const status = statusOf(cert, today);
                const days = cert.expiry_date ? daysUntil(cert.expiry_date, today) : null;
                const pdfUrl = cert.path ? signedUrls[cert.path] : undefined;
                return (
                  <article key={p.id} className="trow" role="row">
                    <div className="c-prop" role="cell">
                      <div className="p-name">{p.name}</div>
                      {p.address && <div className="p-addr">{p.address}</div>}
                      {p.notes && <div className="p-note">{p.notes}</div>}
                    </div>

                    <div className="c-issued" role="cell">
                      <span className="cell-label">{view.issued}</span>
                      <span className="date">{formatDate(cert.issue_date)}</span>
                    </div>

                    <div className="c-expires" role="cell">
                      <span className="cell-label">{view.ends}</span>
                      <span className="date">
                        {kind === 'tenancy' && cert.issue_date && !cert.expiry_date ? 'No end date' : formatDate(cert.expiry_date)}
                      </span>
                      {days !== null && <span className={`days ${status}`}>{timeLeft(days, kind)}</span>}
                    </div>

                    <div className="c-status" role="cell">
                      <span className={`badge ${status}`}>
                        {statusText(kind, cert, today)}
                      </span>
                      {kind === 'epc' && p.epc_rating && (
                        <span className={`rating${ratingBelowMinimum(p.epc_rating) ? ' low' : ''}`}>
                          Rating {p.epc_rating}
                          {ratingBelowMinimum(p.epc_rating) && ': below E'}
                        </span>
                      )}
                    </div>

                    <div className="c-cert" role="cell">
                      {cert.url && (
                        <a className="cert-link" href={cert.url} target="_blank" rel="noopener noreferrer">
                          Open link
                        </a>
                      )}
                      {cert.path && (
                        <a
                          className="cert-link"
                          href={pdfUrl ?? '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-disabled={!pdfUrl}
                          onClick={(e) => {
                            if (!pdfUrl) e.preventDefault();
                          }}
                        >
                          {pdfUrl ? 'View PDF' : 'Loading PDF…'}
                        </a>
                      )}
                      {!cert.url && !cert.path && <span className="cert-none">None added</span>}
                    </div>

                    <div className="c-actions" role="cell">
                      <button className="btn small" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                        Edit
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

        </div>
      </main>

      <div className="mobile-bar">
        <button className="btn primary" onClick={() => setEditing('new')} disabled={busy}>
          Add property
        </button>
      </div>

      {editing && (
        <PropertyForm
          kind={kind}
          initial={editing === 'new' ? null : editing}
          userId={userId}
          pdfUrl={editing !== 'new' ? signedUrls[certificateOf(editing, kind).path ?? ''] : undefined}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            await reload();
            flash(msg);
          }}
        />
      )}
    </>
  );
}
