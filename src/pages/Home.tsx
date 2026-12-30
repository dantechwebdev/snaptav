import { useState, type FormEvent } from 'react';
import type { User } from '../types';
import { api, errorMessage } from '../lib/api';
import { Link, navigate } from '../lib/router';
import { cardCls, errorBox, inputCls, labelCls, primaryBtn } from '../lib/ui';

const BLOCK_TYPES = [
  { icon: '✎', name: 'Text', blurb: 'Headings, paragraphs, quotes, lists and links — write it the way you want it read.' },
  { icon: '🖼', name: 'Images', blurb: 'Photo galleries in a grid, carousel or stack. Recipients download originals, or everything as one ZIP.' },
  { icon: '🎵', name: 'Audio', blurb: 'Upload a file or record with your microphone. A clean player with cover art and download.' },
  { icon: '🎬', name: 'Video', blurb: 'Upload or record with your camera, pick a poster frame, and share a player that just works.' },
];

export function Landing() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16">
      <section className="py-14 text-center sm:py-20">
        <h1 className="text-4xl font-bold leading-tight text-neutral-900 dark:text-white sm:text-5xl">
          Create anything. Generate one link. Share everywhere.
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-neutral-600 dark:text-neutral-300">
          SnaPTAV turns text, images, audio and video into one lightweight page.
          Publish it, send the link, and anyone can open it — no account needed —
          play everything, and download the original files.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/register" className={`${primaryBtn} px-7 text-base`}>Create your first page</Link>
          <Link
            to="/login"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-neutral-300 px-7 text-base font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            Log in
          </Link>
        </div>
      </section>

      <section aria-labelledby="blocks-heading">
        <h2 id="blocks-heading" className="text-center text-2xl font-bold text-neutral-900 dark:text-white">
          Four blocks. That is the whole editor.
        </h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {BLOCK_TYPES.map((b) => (
            <div key={b.name} className={cardCls}>
              <div aria-hidden="true" className="text-3xl">{b.icon}</div>
              <h3 className="mt-2 text-lg font-semibold text-neutral-900 dark:text-white">{b.name}</h3>
              <p className="mt-1 text-neutral-600 dark:text-neutral-300">{b.blurb}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-12 grid gap-4 sm:grid-cols-3" aria-label="How it works">
        {[
          { step: '1', title: 'Build your page', text: 'Add blocks, drag them into order, preview exactly what recipients will see. Drafts save automatically.' },
          { step: '2', title: 'Choose how long it lives', text: 'Publish for an hour, a day, a week, a month — or permanently. Revoke the link any time.' },
          { step: '3', title: 'Share one link', text: 'Recipients open /p/your-link on any device, in light or dark mode, and download original-quality files.' },
        ].map((s) => (
          <div key={s.step} className={cardCls}>
            <div aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-700 font-bold text-white dark:bg-teal-600">
              {s.step}
            </div>
            <h3 className="mt-3 font-semibold text-neutral-900 dark:text-white">{s.title}</h3>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{s.text}</p>
          </div>
        ))}
      </section>

      <section className="mt-12 text-center">
        <h2 className="text-2xl font-bold text-neutral-900 dark:text-white">Your files stay yours</h2>
        <p className="mx-auto mt-2 max-w-2xl text-neutral-600 dark:text-neutral-300">
          Originals are stored unchanged for download. Links expire or can be revoked when you say so.
          Pages follow each reader&apos;s own light or dark preference.
        </p>
        <Link to="/register" className={`${primaryBtn} mt-6 px-7 text-base`}>Get started — it&apos;s free</Link>
      </section>
    </main>
  );
}

/* ---------------------------------- Auth ---------------------------------- */

function AuthShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-md px-4 py-12">
      <h1 className="text-center text-3xl font-bold text-neutral-900 dark:text-white">{title}</h1>
      <div className={`${cardCls} mt-6`}>{children}</div>
    </main>
  );
}

export function LoginPage({ onAuthed }: { onAuthed: (u: User) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const { user } = await api<{ user: User }>('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email: email.trim(), password }),
      });
      onAuthed(user);
      navigate('/dashboard');
    } catch (err) {
      setError(errorMessage(err, 'Could not log in. Check your email and password.'));
    } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Log in to SnaPTAV">
      <form onSubmit={submit} className="space-y-4">
        {error && <p role="alert" className={errorBox}>{error}</p>}
        <div>
          <label htmlFor="login-email" className={labelCls}>Email</label>
          <input id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="login-password" className={labelCls}>Password</label>
          <input id="login-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
        </div>
        <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>{busy ? 'Logging in…' : 'Log in'}</button>
        <div className="flex justify-between text-sm">
          <Link to="/forgot" className="text-teal-700 underline dark:text-teal-300">Forgot password?</Link>
          <Link to="/register" className="text-teal-700 underline dark:text-teal-300">Create account</Link>
        </div>
      </form>
    </AuthShell>
  );
}

export function RegisterPage({ onAuthed }: { onAuthed: (u: User) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const { user } = await api<{ user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password, ...(name.trim() ? { name: name.trim() } : {}) }),
      });
      onAuthed(user);
      navigate('/dashboard');
    } catch (err) {
      setError(errorMessage(err, 'Could not create your account.'));
    } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Create your account">
      <form onSubmit={submit} className="space-y-4">
        {error && <p role="alert" className={errorBox}>{error}</p>}
        <div>
          <label htmlFor="reg-name" className={labelCls}>Name <span className="font-normal text-neutral-500">(optional)</span></label>
          <input id="reg-name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="reg-email" className={labelCls}>Email</label>
          <input id="reg-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="reg-password" className={labelCls}>Password</label>
          <input id="reg-password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">At least 8 characters.</p>
        </div>
        <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="text-center text-sm text-neutral-600 dark:text-neutral-300">
          Already have an account? <Link to="/login" className="text-teal-700 underline dark:text-teal-300">Log in</Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function ForgotPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api('/api/auth/forgot', { method: 'POST', body: JSON.stringify({ email: email.trim() }) });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not send the reset email.'));
    } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Reset your password">
      {sent ? (
        <div className="space-y-4 text-center">
          <p role="status" className="text-neutral-700 dark:text-neutral-200">
            If an account exists for <strong>{email}</strong>, a password reset link is on its way.
            Check your inbox (and spam folder).
          </p>
          <Link to="/login" className="text-teal-700 underline dark:text-teal-300">Back to log in</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <p role="alert" className={errorBox}>{error}</p>}
          <p className="text-sm text-neutral-600 dark:text-neutral-300">Enter your account email and we will send you a reset link.</p>
          <div>
            <label htmlFor="forgot-email" className={labelCls}>Email</label>
            <input id="forgot-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
          </div>
          <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>{busy ? 'Sending…' : 'Send reset link'}</button>
          <p className="text-center text-sm">
            <Link to="/login" className="text-teal-700 underline dark:text-teal-300">Back to log in</Link>
          </p>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPage({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError(null);
    try {
      await api('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token, password }) });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err, 'This reset link is invalid or has expired. Request a new one.'));
    } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Choose a new password">
      {done ? (
        <div className="space-y-4 text-center">
          <p role="status" className="text-neutral-700 dark:text-neutral-200">Your password has been reset.</p>
          <Link to="/login" className={primaryBtn}>Log in</Link>
        </div>
      ) : !token ? (
        <div className="space-y-4 text-center">
          <p role="alert" className={errorBox}>This reset link is missing its token.</p>
          <Link to="/forgot" className="text-teal-700 underline dark:text-teal-300">Request a new reset link</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error && <p role="alert" className={errorBox}>{error}</p>}
          <div>
            <label htmlFor="reset-password" className={labelCls}>New password</label>
            <input id="reset-password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="reset-confirm" className={labelCls}>Confirm new password</label>
            <input id="reset-confirm" type="password" required minLength={8} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputCls} />
          </div>
          <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>{busy ? 'Resetting…' : 'Reset password'}</button>
        </form>
      )}
    </AuthShell>
  );
}
