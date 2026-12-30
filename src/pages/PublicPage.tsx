import { useEffect, useState } from 'react';
import type { Block, PublicPublication } from '../types';
import { ApiError, api, formatDate } from '../lib/api';
import { Link } from '../lib/router';
import { ThemeControl } from '../lib/theme';
import { PublicationRenderer } from '../components/PublicationRenderer';
import { primaryBtn } from '../lib/ui';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; publication: PublicPublication; blocks: Block[] }
  | { kind: 'expired' }
  | { kind: 'revoked' }
  | { kind: 'notfound' }
  | { kind: 'error' };

export function PublicPage({ publicId }: { publicId: string }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    api<{ publication: PublicPublication; blocks: Block[] }>(`/api/public/${encodeURIComponent(publicId)}`)
      .then((data) => {
        if (cancelled) return;
        setState({ kind: 'ok', publication: data.publication, blocks: data.blocks ?? [] });
        document.title = `${data.publication.title || 'Untitled'} · SnaPTAV`;
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 410) {
          setState({ kind: err.data.error === 'revoked' ? 'revoked' : 'expired' });
        } else if (err instanceof ApiError && err.status === 404) {
          setState({ kind: 'notfound' });
        } else {
          setState({ kind: 'error' });
        }
      });
    return () => { cancelled = true; document.title = 'SnaPTAV'; };
  }, [publicId]);

  // Force lazy images to load before printing so the PDF is not missing photos.
  const printPage = async () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.public-page main img')];
    imgs.forEach((img) => { img.loading = 'eager'; });
    await Promise.race([
      Promise.all(imgs.map((img) => img.decode().catch(() => undefined))),
      new Promise((r) => setTimeout(r, 2000)),
    ]);
    window.print();
  };

  return (
    <div className="public-page flex min-h-screen flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-50">
      <header className="print-hide mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-4">
        <Link to="/" className="text-lg font-bold tracking-tight" aria-label="SnaPTAV home">
          Sna<span className="text-teal-700 dark:text-teal-400">PTAV</span>
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {state.kind === 'ok' && <button type="button" onClick={() => void printPage()} className={primaryBtn}>Print / Save PDF</button>}
          <ThemeControl compact />
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-12">
        {state.kind === 'loading' && (
          <p role="status" className="py-20 text-center text-neutral-500 dark:text-neutral-400">Loading…</p>
        )}

        {state.kind === 'ok' && (
          <>
            <PublicationRenderer
              title={state.publication.title}
              description={state.publication.description}
              templateId={state.publication.templateId}
              blocks={state.blocks}
              zipUrlFor={(blockId) => `/api/public/${encodeURIComponent(publicId)}/blocks/${encodeURIComponent(blockId)}/zip`}
            />
            <p className="print-hide mt-10 text-sm text-neutral-500 dark:text-neutral-400">
              {state.publication.publishedAt && <>Published {formatDate(state.publication.publishedAt)}. </>}
              {state.publication.expiresAt
                ? <>This link expires {formatDate(state.publication.expiresAt)} — download anything you want to keep.</>
                : <>This is a permanent link.</>}
            </p>
          </>
        )}

        {(state.kind === 'expired' || state.kind === 'revoked' || state.kind === 'notfound' || state.kind === 'error') && (
          <div className="py-20 text-center">
            <div aria-hidden="true" className="text-5xl">
              {state.kind === 'expired' ? '⌛' : state.kind === 'revoked' ? '🔒' : '🔍'}
            </div>
            <h1 className="mt-4 text-2xl font-bold">
              {state.kind === 'expired' && 'This link has expired'}
              {state.kind === 'revoked' && 'This link is no longer available'}
              {state.kind === 'notfound' && 'Page not found'}
              {state.kind === 'error' && 'Something went wrong'}
            </h1>
            <p className="mx-auto mt-2 max-w-md text-neutral-600 dark:text-neutral-300">
              {state.kind === 'expired' && 'The creator set this page to live for a limited time, and that time has passed. Ask them to publish it again if you still need it.'}
              {state.kind === 'revoked' && 'The creator has revoked this link, so the page can no longer be opened.'}
              {state.kind === 'notfound' && 'Check the link for typos — it may have been copied incompletely.'}
              {state.kind === 'error' && 'We could not load this page. Check your connection and try again.'}
            </p>
            {state.kind === 'error' && (
              <button type="button" onClick={() => window.location.reload()} className={`${primaryBtn} mt-6`}>
                Try again
              </button>
            )}
          </div>
        )}
      </main>

      <footer className="print-hide border-t border-neutral-200 py-6 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
        Made with{' '}
        <Link to="/" className="font-semibold text-teal-700 hover:underline dark:text-teal-300">SnaPTAV</Link>
        {' · '}
        <Link to="/register" className="text-teal-700 hover:underline dark:text-teal-300">Create your own page</Link>
      </footer>
    </div>
  );
}
