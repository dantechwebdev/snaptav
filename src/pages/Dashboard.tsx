import { useCallback, useEffect, useState } from 'react';
import type { Publication } from '../types';
import { api, errorMessage, formatDate } from '../lib/api';
import { Link, navigate } from '../lib/router';
import { cardCls, dangerBtn, errorBox, ghostBtn, primaryBtn } from '../lib/ui';

function statusBadge(pub: Publication): { label: string; cls: string } {
  const expired = pub.expiresAt && new Date(pub.expiresAt).getTime() < Date.now();
  if (pub.status === 'published' && expired) {
    return { label: 'Expired', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' };
  }
  switch (pub.status) {
    case 'published':
      return { label: 'Published', cls: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300' };
    case 'revoked':
      return { label: 'Revoked', cls: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' };
    case 'expired':
      return { label: 'Expired', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' };
    default:
      return { label: 'Draft', cls: 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300' };
  }
}

export function DashboardPage() {
  const [pubs, setPubs] = useState<Publication[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { publications } = await api<{ publications: Publication[] }>('/api/publications');
      setPubs(publications);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your publications.'));
      setPubs([]);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setCreating(true); setError(null);
    try {
      const { publication } = await api<{ publication: Publication }>('/api/publications', {
        method: 'POST', body: JSON.stringify({}),
      });
      navigate(`/edit/${publication.id}`);
    } catch (err) {
      setError(errorMessage(err, 'Could not create a new publication.'));
      setCreating(false);
    }
  };

  const copyLink = async (pub: Publication) => {
    if (!pub.publicId) return;
    const url = `${window.location.origin}/p/${pub.publicId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(pub.id);
      window.setTimeout(() => setCopiedId((c) => (c === pub.id ? null : c)), 2500);
    } catch {
      window.prompt('Copy this link:', url);
    }
  };

  const revoke = async (pub: Publication) => {
    if (!window.confirm(`Revoke the public link for "${pub.title || 'Untitled'}"? Anyone with the link will no longer be able to open it.`)) return;
    setBusyId(pub.id); setError(null);
    try {
      await api(`/api/publications/${pub.id}/revoke`, { method: 'POST', body: '{}' });
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not revoke this publication.'));
    } finally { setBusyId(null); }
  };

  const remove = async (pub: Publication) => {
    if (!window.confirm(`Delete "${pub.title || 'Untitled'}" permanently? Its page and files will be removed. This cannot be undone.`)) return;
    setBusyId(pub.id); setError(null);
    try {
      await api(`/api/publications/${pub.id}`, { method: 'DELETE' });
      setPubs((list) => (list ?? []).filter((p) => p.id !== pub.id));
    } catch (err) {
      setError(errorMessage(err, 'Could not delete this publication.'));
    } finally { setBusyId(null); }
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-neutral-900 dark:text-white">My publications</h1>
        <button type="button" onClick={() => void create()} disabled={creating} className={primaryBtn}>
          {creating ? 'Creating…' : '+ New publication'}
        </button>
      </div>

      {error && <p role="alert" className={`${errorBox} mt-4`}>{error}</p>}

      {pubs === null ? (
        <p role="status" className="mt-10 text-center text-neutral-500 dark:text-neutral-400">Loading your publications…</p>
      ) : pubs.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-neutral-300 px-6 py-14 text-center dark:border-neutral-700">
          <div aria-hidden="true" className="text-4xl">✎ 🖼 🎵 🎬</div>
          <h2 className="mt-3 text-xl font-semibold text-neutral-900 dark:text-white">Nothing here yet</h2>
          <p className="mx-auto mt-1 max-w-md text-neutral-600 dark:text-neutral-300">
            Create your first publication: add text, images, audio or video, publish, and share one link.
          </p>
          <button type="button" onClick={() => void create()} disabled={creating} className={`${primaryBtn} mt-5`}>
            {creating ? 'Creating…' : 'Create your first publication'}
          </button>
        </div>
      ) : (
        <ul className="mt-6 space-y-4">
          {pubs.map((pub) => {
            const badge = statusBadge(pub);
            const isLive = pub.status === 'published' && pub.publicId;
            return (
              <li key={pub.id} className={cardCls}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="min-w-0 text-lg font-semibold text-neutral-900 dark:text-white">
                    <Link to={`/edit/${pub.id}`} className="hover:underline">{pub.title || 'Untitled'}</Link>
                  </h2>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${badge.cls}`}>{badge.label}</span>
                </div>
                {pub.description && <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{pub.description}</p>}
                <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
                  Updated {formatDate(pub.updatedAt)}
                  {pub.publishedAt && <> · Published {formatDate(pub.publishedAt)}</>}
                  {pub.status === 'published' && (
                    pub.expiresAt ? <> · Expires {formatDate(pub.expiresAt)}</> : <> · Permanent link</>
                  )}
                </p>
                {isLive && (
                  <p className="mt-1 break-all text-sm text-teal-700 dark:text-teal-300">
                    {window.location.origin}/p/{pub.publicId}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link to={`/edit/${pub.id}`} className={primaryBtn}>Open editor</Link>
                  {isLive && (
                    <>
                      <button type="button" onClick={() => void copyLink(pub)} className={ghostBtn}>
                        {copiedId === pub.id ? '✓ Link copied' : 'Copy link'}
                      </button>
                      <a href={`/p/${pub.publicId}`} target="_blank" rel="noopener noreferrer" className={ghostBtn}>
                        View page
                      </a>
                      <button type="button" onClick={() => void revoke(pub)} disabled={busyId === pub.id} className={ghostBtn}>
                        Revoke link
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => void remove(pub)} disabled={busyId === pub.id} className={dangerBtn}>
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
