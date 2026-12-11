'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import type { Property, Status } from '@/lib/types';
import { daysLabel, daysUntil, formatDate, statusFor, todayISO } from '@/lib/dates';
import { parseImport, toCSV } from '@/lib/csv';
import PropertyForm from './PropertyForm';

type Props = {
  userId: string;
  email: string;
  initial: Property[];
  loadError: string | null;
};

const STATUS_TEXT: Record<Status, string> = {
  valid: 'Valid',
  due: 'Due soon',
  expired: 'Expired',
  none: 'No EICR',
};

function sortByExpiry(a: Property, b: Property): number {
  if (a.expiry_date && b.expiry_date) {
    if (a.expiry_date !== b.expiry_date) return a.expiry_date < b.expiry_date ? -1 : 1;
  } else if (a.expiry_date) return -1;
  else if (b.expiry_date) return 1;
  return a.name.localeCompare(b.name);
}

export default function Dashboard({ userId, email, initial, loadError }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const importRef = useRef<HTMLInputElement>(null);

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
      setError(`Could not load data: ${error.message}`);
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
    const paths = items.map((p) => p.certificate_path).filter((p): p is string => !!p);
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

  const sorted = useMemo(() => [...items].sort(sortByExpiry), [items]);
  const counts = useMemo(() => {
    const c = { valid: 0, due: 0, expired: 0, none: 0 };
    items.forEach((p) => c[statusFor(p.expiry_date, today)]++);
    return c;
  }, [items, today]);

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
      setError(`Import stopped. No rows were changed.\n${errors.slice(0, 8).join('\n')}`);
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
      setError(`Import failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.replace('/login');
    router.refresh();
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <h1>EICR Tracker</h1>
          <div className="sub">
            {items.length} {items.length === 1 ? 'property' : 'properties'} · sorted by expiry
          </div>
        </div>
        <button
          className="btn icon"
          aria-label="Menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
        >
          ⋯
        </button>
      </header>

      {menuOpen && (
        <div className="menu">
          <div className="who">Signed in as {email}</div>
          <button className="btn block" onClick={exportCsv} disabled={items.length === 0}>
            ⬇︎ Export CSV backup
          </button>
          <button className="btn block" onClick={() => importRef.current?.click()} disabled={busy}>
            ⬆︎ Import CSV
          </button>
          <button className="btn block" onClick={() => { setMenuOpen(false); reload(); }}>
            ↻ Refresh
          </button>
          <button className="btn ghost block" onClick={signOut}>
            Sign out
          </button>
        </div>
      )}
      <input
        ref={importRef}
        type="file"
        accept=".csv,text/csv"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) importCsv(f);
        }}
      />

      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner ok">{notice}</div>}

      <section className="summary" aria-label="Summary">
        <div className="chip red">
          <strong>{counts.expired}</strong>
          <span>Expired</span>
        </div>
        <div className="chip amber">
          <strong>{counts.due}</strong>
          <span>Due ≤ 60 days</span>
        </div>
        <div className="chip green">
          <strong>{counts.valid}</strong>
          <span>Valid</span>
        </div>
      </section>

      {sorted.length === 0 ? (
        <div className="empty">
          <p>No properties yet.</p>
          <p>Tap “Add property” to add your first EICR.</p>
        </div>
      ) : (
        <div className="list">
          {sorted.map((p) => {
            const status = statusFor(p.expiry_date, today);
            const days = p.expiry_date ? daysUntil(p.expiry_date, today) : null;
            const pdfUrl = p.certificate_path ? signedUrls[p.certificate_path] : undefined;
            return (
              <article key={p.id} className={`card ${status}`}>
                <div className="card-head">
                  <div>
                    <h2>{p.name}</h2>
                    {p.address && <div className="addr">{p.address}</div>}
                  </div>
                  <span className={`pill ${status}`}>{STATUS_TEXT[status]}</span>
                </div>

                <div className="meta">
                  <span>
                    Issued <b>{formatDate(p.issue_date)}</b>
                  </span>
                  <span>
                    Expires <b>{formatDate(p.expiry_date)}</b>
                  </span>
                  {days !== null && <span className={`days ${status}`}>{daysLabel(days)}</span>}
                </div>

                {p.notes && <p className="notes">{p.notes}</p>}

                <div className="actions">
                  {p.certificate_url && (
                    <a className="btn small" href={p.certificate_url} target="_blank" rel="noopener noreferrer">
                      🔗 Certificate link
                    </a>
                  )}
                  {p.certificate_path && (
                    <a
                      className="btn small"
                      href={pdfUrl ?? '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-disabled={!pdfUrl}
                      onClick={(e) => {
                        if (!pdfUrl) e.preventDefault();
                      }}
                    >
                      📄 {pdfUrl ? 'View PDF' : 'Loading PDF…'}
                    </a>
                  )}
                  <button className="btn small" onClick={() => setEditing(p)}>
                    ✎ Edit
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <button className="btn primary fab" onClick={() => setEditing('new')} disabled={busy}>
        + Add property
      </button>

      {editing && (
        <PropertyForm
          initial={editing === 'new' ? null : editing}
          userId={userId}
          pdfUrl={editing !== 'new' && editing.certificate_path ? signedUrls[editing.certificate_path] : undefined}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            await reload();
            flash(msg);
          }}
        />
      )}
    </main>
  );
}
