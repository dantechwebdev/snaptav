import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../lib/api';

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

const btn =
  'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800';

function useMediaState(ref: React.RefObject<HTMLMediaElement>) {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setTime(el.currentTime);
    const onMeta = () => setDuration(Number.isFinite(el.duration) ? el.duration : 0);
    const onError = () => setError('This media could not be loaded. It may have expired — try reloading the page.');
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    el.addEventListener('error', onError);
    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
      el.removeEventListener('error', onError);
    };
  }, [ref]);

  const toggle = () => {
    const el = ref.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => setError('Playback was blocked. Tap play again.'));
    else el.pause();
  };
  const seek = (v: number) => {
    const el = ref.current;
    if (!el) return;
    el.currentTime = v;
    setTime(v);
  };
  const changeVolume = (v: number) => {
    const el = ref.current;
    if (el) el.volume = v;
    setVolume(v);
  };
  const changeSpeed = (v: number) => {
    const el = ref.current;
    if (el) el.playbackRate = v;
    setSpeed(v);
  };
  return { playing, time, duration, volume, speed, error, toggle, seek, changeVolume, changeSpeed };
}

function Controls({
  state,
  label,
  downloadUrl,
  downloadLabel,
  extra,
}: {
  state: ReturnType<typeof useMediaState>;
  label: string;
  downloadUrl?: string;
  downloadLabel: string;
  extra?: React.ReactNode;
}) {
  const { playing, time, duration, volume, speed, toggle, seek, changeVolume, changeSpeed } = state;
  return (
    <div className="player-controls print-hide flex flex-wrap items-center gap-x-2 gap-y-1">
      <button type="button" onClick={toggle} aria-label={playing ? `Pause ${label}` : `Play ${label}`} className={`${btn} bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500`}>
        {playing ? '❚❚' : '▶'}
      </button>
      <span className="min-w-20 text-sm tabular-nums text-neutral-600 dark:text-neutral-300" aria-live="off">
        {formatTime(time)} / {formatTime(duration)}
      </span>
      <input
        type="range"
        aria-label={`Seek ${label}`}
        min={0}
        max={duration || 0}
        step={0.1}
        value={Math.min(time, duration || 0)}
        onChange={(e) => seek(Number(e.target.value))}
        className="min-w-28 flex-1"
      />
      <label className="flex items-center gap-1 text-sm text-neutral-600 dark:text-neutral-300">
        <span aria-hidden="true">🔊</span>
        <span className="sr-only">Volume</span>
        <input
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => changeVolume(Number(e.target.value))}
          className="w-16 sm:w-20"
        />
      </label>
      <label className="flex items-center gap-1 text-sm text-neutral-600 dark:text-neutral-300">
        <span className="sr-only">Playback speed</span>
        <select
          aria-label="Playback speed"
          value={speed}
          onChange={(e) => changeSpeed(Number(e.target.value))}
          className="min-h-11 rounded-lg border border-neutral-300 bg-white px-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>{s}×</option>
          ))}
        </select>
      </label>
      {extra}
      {downloadUrl && (
        <a href={downloadUrl} download className={`${btn} border border-neutral-300 dark:border-neutral-700`}>
          ↓ {downloadLabel}
        </a>
      )}
    </div>
  );
}

export function AudioPlayer({
  src,
  title,
  description,
  downloadUrl,
  coverUrl,
}: {
  src: string;
  title?: string;
  description?: string;
  downloadUrl?: string;
  coverUrl?: string;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const state = useMediaState(ref);
  const label = title || 'audio';
  return (
    <figure className="rounded-2xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900">
      <div className="flex items-start gap-4">
        {coverUrl ? (
          <img src={coverUrl} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover sm:h-20 sm:w-20" loading="lazy" />
        ) : (
          <div aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-2xl dark:bg-teal-950 sm:h-20 sm:w-20">
            🎵
          </div>
        )}
        <figcaption className="min-w-0 flex-1">
          {title && <div className="font-semibold text-neutral-900 dark:text-white">{title}</div>}
          {description && <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-300">{description}</p>}
          <div className="mt-2">
            <Controls state={state} label={label} downloadUrl={downloadUrl} downloadLabel="Download audio" />
          </div>
        </figcaption>
      </div>
      {state.error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{state.error}</p>}
      <audio ref={ref} src={src} preload="metadata" aria-label={label} />
    </figure>
  );
}

export function VideoPlayer({
  src,
  title,
  description,
  downloadUrl,
  posterUrl,
}: {
  src: string;
  title?: string;
  description?: string;
  downloadUrl?: string;
  posterUrl?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const state = useMediaState(ref);
  const label = title || 'video';

  const fullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <figure className="overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <div ref={wrapRef} className="bg-black">
        <video
          ref={ref}
          src={src}
          poster={posterUrl}
          preload="metadata"
          playsInline
          aria-label={label}
          onClick={state.toggle}
          className="aspect-video max-h-[80vh] w-full object-contain"
        />
      </div>
      <figcaption className="p-4">
        {title && <div className="font-semibold text-neutral-900 dark:text-white">{title}</div>}
        {description && <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-300">{description}</p>}
        <div className="mt-2">
          <Controls
            state={state}
            label={label}
            downloadUrl={downloadUrl}
            downloadLabel="Download video"
            extra={
              <button type="button" onClick={fullscreen} aria-label="Toggle fullscreen" className={btn}>
                ⛶ Fullscreen
              </button>
            }
          />
        </div>
        {state.error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{state.error}</p>}
      </figcaption>
    </figure>
  );
}
