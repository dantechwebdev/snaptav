import { useEffect, useState } from 'react';

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'snaptav-theme';
const EVENT = 'snaptav-theme-change';

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch { /* storage unavailable */ }
  return 'system';
}

export function applyTheme(pref: ThemePref = getThemePref()): void {
  const dark =
    pref === 'dark' ||
    (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
}

export function setThemePref(pref: ThemePref): void {
  try { localStorage.setItem(KEY, pref); } catch { /* ignore */ }
  applyTheme(pref);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: pref }));
}

/** Call once at startup: applies the saved preference and follows OS changes in System mode. */
export function initTheme(): void {
  applyTheme();
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => {
    if (getThemePref() === 'system') applyTheme('system');
  });
}

export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(getThemePref);
  useEffect(() => {
    const onChange = (e: Event) => setPref((e as CustomEvent<ThemePref>).detail);
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  return [pref, setThemePref];
}

const OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function ThemeControl({ compact = false }: { compact?: boolean }) {
  const [pref, setPref] = useThemePref();
  return (
    <div className="flex items-center gap-2">
      {!compact && (
        <span id="appearance-label" className="text-sm text-neutral-500 dark:text-neutral-400">
          Appearance
        </span>
      )}
      <div
        role="group"
        aria-label="Appearance"
        className="inline-flex rounded-full border border-neutral-300 bg-white p-0.5 dark:border-neutral-700 dark:bg-neutral-900"
      >
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={pref === o.value}
            onClick={() => setPref(o.value)}
            className={`min-h-10 rounded-full px-3 text-sm transition-colors ${
              pref === o.value
                ? 'bg-teal-700 font-medium text-white dark:bg-teal-600'
                : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-300 dark:hover:text-white'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
