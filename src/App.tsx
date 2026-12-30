import { useEffect, useState } from 'react';
import type { User } from './types';
import { api } from './lib/api';
import { Link, navigate, useRoute } from './lib/router';
import { ThemeControl } from './lib/theme';
import { ghostBtn, primaryBtn } from './lib/ui';
import { ForgotPage, Landing, LoginPage, RegisterPage, ResetPage } from './pages/Home';
import { DashboardPage } from './pages/Dashboard';
import { EditorPage } from './pages/Editor';
import { PublicPage } from './pages/PublicPage';

export default function App() {
  const { path, search } = useRoute();
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api<{ user: User }>('/api/auth/me')
      .then(({ user: me }) => { if (!cancelled) setUser(me); })
      .catch(() => { if (!cancelled) setUser(null); })
      .finally(() => { if (!cancelled) setAuthChecked(true); });
    return () => { cancelled = true; };
  }, []);

  const logout = async () => {
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch { /* still clear locally */ }
    setUser(null);
    navigate('/');
  };

  // Public pages stand alone: no creator chrome, recipient's own theme.
  const publicMatch = path.match(/^\/p\/([^/]+)\/?$/);
  if (publicMatch) return <PublicPage publicId={decodeURIComponent(publicMatch[1])} />;

  const editMatch = path.match(/^\/edit\/([^/]+)\/?$/);
  const needsAuth = path === '/dashboard' || !!editMatch;

  let page: React.ReactNode;
  if (!authChecked && (needsAuth || path === '/' || path === '/login' || path === '/register')) {
    page = <main className="px-4 py-20 text-center text-neutral-500 dark:text-neutral-400" role="status">Loading…</main>;
  } else if (path === '/') {
    page = user ? <DashboardPage /> : <Landing />;
  } else if (path === '/login') {
    page = user ? <DashboardPage /> : <LoginPage onAuthed={setUser} />;
  } else if (path === '/register') {
    page = user ? <DashboardPage /> : <RegisterPage onAuthed={setUser} />;
  } else if (path === '/forgot') {
    page = <ForgotPage />;
  } else if (path === '/reset' || path === '/reset-password') {
    page = <ResetPage token={new URLSearchParams(search).get('token') ?? ''} />;
  } else if (path === '/dashboard') {
    page = user ? <DashboardPage /> : <LoginPage onAuthed={setUser} />;
  } else if (editMatch) {
    // Editor has its own chrome (back link, save state, preview, publish).
    if (!user) page = <LoginPage onAuthed={setUser} />;
    else return <EditorPage key={editMatch[1]} id={decodeURIComponent(editMatch[1])} />;
  } else {
    page = (
      <main className="mx-auto w-full max-w-2xl px-4 py-20 text-center">
        <div aria-hidden="true" className="text-5xl">🔍</div>
        <h1 className="mt-4 text-2xl font-bold text-neutral-900 dark:text-white">Page not found</h1>
        <p className="mt-2 text-neutral-600 dark:text-neutral-300">That address does not exist on SnaPTAV.</p>
        <Link to="/" className={`${primaryBtn} mt-6`}>Go home</Link>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-50">
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <Link to="/" className="text-xl font-bold tracking-tight" aria-label="SnaPTAV home">
            Sna<span className="text-teal-700 dark:text-teal-400">PTAV</span>
          </Link>
          <nav aria-label="Main" className="ml-auto flex flex-wrap items-center gap-2">
            <ThemeControl compact />
            {authChecked && (user ? (
              <>
                <Link to="/dashboard" className={ghostBtn}>My publications</Link>
                <span className="hidden max-w-40 truncate text-sm text-neutral-500 dark:text-neutral-400 sm:inline" title={user.email}>
                  {user.name || user.email}
                </span>
                <button type="button" onClick={() => void logout()} className={ghostBtn}>Log out</button>
              </>
            ) : (
              <>
                <Link to="/login" className={ghostBtn}>Log in</Link>
                <Link to="/register" className={primaryBtn}>Create account</Link>
              </>
            ))}
          </nav>
        </div>
      </header>
      <div className="flex-1">{page}</div>
      <footer className="border-t border-neutral-200 py-6 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
        SnaPTAV — Create anything. Generate one link. Share everywhere.
      </footer>
    </div>
  );
}
