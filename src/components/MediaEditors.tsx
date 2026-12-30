import { useEffect, useRef, useState } from 'react';
import type { AudioContent, ImageContent, ImageItem, VideoContent } from '../types';
import { errorMessage, formatBytes, formatTime, makeImageDerivative, uid, uploadAsset, validateFile } from '../lib/api';
import { AudioPlayer, VideoPlayer } from './players';

export type PendingReporter = (key: string, pending: boolean) => void;

const inputCls =
  'w-full min-h-11 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-neutral-900 placeholder:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50';
const primaryBtn =
  'inline-flex min-h-11 items-center justify-center rounded-full bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500';
const ghostBtn =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-neutral-300 px-4 text-sm font-medium text-neutral-700 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800';
const dangerBtn =
  'inline-flex min-h-11 items-center justify-center rounded-full border border-red-300 px-4 text-sm font-medium text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950';
const labelCls = 'mb-1 block text-sm font-medium text-neutral-700 dark:text-neutral-200';

interface UploadEntry {
  id: string;
  file: File;
  previewUrl?: string;
  progress: number;
  status: 'uploading' | 'failed';
  error?: string;
  stage?: string;
}

function ProgressBar({ entry, onRetry, onRemove }: { entry: UploadEntry; onRetry: () => void; onRemove: () => void }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-800/60">
      <div className="flex items-center gap-3">
        {entry.previewUrl && <img src={entry.previewUrl} alt="" className="h-12 w-12 rounded-lg object-cover" />}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-neutral-800 dark:text-neutral-100">{entry.file.name}</div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            {formatBytes(entry.file.size)}
            {entry.status === 'uploading' && ` · ${entry.stage ?? 'Uploading'} ${entry.progress}%`}
            {entry.status === 'failed' && ' · Upload failed'}
          </div>
          {entry.status === 'uploading' && (
            <div
              role="progressbar"
              aria-valuenow={entry.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Uploading ${entry.file.name}`}
              className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700"
            >
              <div className="h-full bg-teal-600 transition-all" style={{ width: `${entry.progress}%` }} />
            </div>
          )}
          {entry.error && <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-400">{entry.error}</p>}
        </div>
      </div>
      {entry.status === 'failed' && (
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={onRetry} className={primaryBtn}>Retry upload</button>
          <button type="button" onClick={onRemove} className={ghostBtn}>Remove</button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------- Image --------------------------------- */

export function ImageBlockEditor({
  blockId,
  content,
  onChange,
  reportPending,
}: {
  blockId: string;
  content: ImageContent;
  onChange: (c: ImageContent) => void;
  reportPending: PendingReporter;
}) {
  const [entries, setEntries] = useState<UploadEntry[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const contentRef = useRef(content);
  contentRef.current = content;
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const updateEntry = (id: string, patch: Partial<UploadEntry>) =>
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const uploadOne = async (entry: UploadEntry): Promise<void> => {
    const key = `${blockId}:${entry.id}`;
    reportPending(key, true);
    updateEntry(entry.id, { status: 'uploading', error: undefined, progress: 0, stage: 'Uploading original' });
    try {
      const assetId = await uploadAsset(entry.file, {
        filename: entry.file.name,
        mimeType: entry.file.type || 'image/jpeg',
        category: 'image',
        kind: 'original',
        onProgress: (pct) => updateEntry(entry.id, { progress: Math.round(pct * 0.9) }),
      });
      // Web-sized derivative (best effort; original is always kept unchanged).
      let derivativeAssetId: string | undefined;
      try {
        updateEntry(entry.id, { stage: 'Preparing web version', progress: 92 });
        const derivative = await makeImageDerivative(entry.file);
        if (derivative) {
          derivativeAssetId = await uploadAsset(derivative, {
            filename: derivative.name,
            mimeType: derivative.type,
            category: 'image',
            kind: 'derivative',
            onProgress: (pct) => updateEntry(entry.id, { progress: 92 + Math.round(pct * 0.08) }),
          });
        }
      } catch { /* derivative is optional */ }

      const image: ImageItem = {
        assetId,
        derivativeAssetId,
        filename: entry.file.name,
        caption: '',
        description: '',
        viewUrl: entry.previewUrl,
      };
      const current = contentRef.current;
      onChange({ ...current, images: [...current.images, image] });
      setEntries((list) => list.filter((e) => e.id !== entry.id));
      reportPending(key, false);
    } catch (err) {
      updateEntry(entry.id, { status: 'failed', error: errorMessage(err, 'Upload failed. Please retry.') });
      // Keep reporting pending so publishing stays blocked until retry/remove.
    }
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const newErrors: string[] = [];
    const valid: UploadEntry[] = [];
    Array.from(files).forEach((file) => {
      const problem = validateFile(file, 'image');
      if (problem) newErrors.push(problem);
      else valid.push({ id: uid(), file, previewUrl: URL.createObjectURL(file), progress: 0, status: 'uploading' });
    });
    setErrors(newErrors);
    if (!valid.length) return;
    setEntries((list) => [...list, ...valid]);
    // Sequential uploads preserve the order the creator picked.
    for (const entry of valid) await uploadOne(entry);
  };

  const removeEntry = (entry: UploadEntry) => {
    reportPending(`${blockId}:${entry.id}`, false);
    setEntries((list) => list.filter((e) => e.id !== entry.id));
  };

  const moveImage = (index: number, dir: -1 | 1) => {
    const images = [...content.images];
    const target = index + dir;
    if (target < 0 || target >= images.length) return;
    [images[index], images[target]] = [images[target], images[index]];
    onChange({ ...content, images });
  };

  const patchImage = (index: number, patch: Partial<ImageItem>) => {
    const images = content.images.map((im, i) => (i === index ? { ...im, ...patch } : im));
    onChange({ ...content, images });
  };

  const layouts: { value: ImageContent['layout']; label: string }[] = [
    { value: 'grid', label: 'Grid' },
    { value: 'carousel', label: 'Carousel' },
    { value: 'stack', label: 'Stack' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => fileRef.current?.click()} className={primaryBtn}>
          + Add images
        </button>
        <button type="button" onClick={() => cameraRef.current?.click()} className={ghostBtn}>
          📷 Take photo
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Choose image files"
          onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          aria-label="Take a photo with the camera"
          onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }}
        />
        <span className="text-xs text-neutral-500 dark:text-neutral-400">Up to 20 MB each. Originals are kept for download.</span>
      </div>

      {errors.map((e, i) => (
        <p key={i} role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{e}</p>
      ))}

      {content.images.length > 0 && (
        <fieldset>
          <legend className={labelCls}>Layout</legend>
          <div className="inline-flex rounded-full border border-neutral-300 p-0.5 dark:border-neutral-700" role="group" aria-label="Image layout">
            {layouts.map((l) => (
              <button
                key={l.value}
                type="button"
                aria-pressed={content.layout === l.value}
                onClick={() => onChange({ ...content, layout: l.value })}
                className={`min-h-10 rounded-full px-4 text-sm ${content.layout === l.value ? 'bg-teal-700 font-medium text-white dark:bg-teal-600' : 'text-neutral-600 dark:text-neutral-300'}`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="space-y-3">
        {content.images.map((image, i) => (
          <div key={`${image.assetId}-${i}`} className="flex gap-3 rounded-xl border border-neutral-200 p-3 dark:border-neutral-700">
            {image.viewUrl ? (
              <img src={image.viewUrl} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" loading="lazy" />
            ) : (
              <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-2xl dark:bg-neutral-800" aria-hidden="true">🖼</div>
            )}
            <div className="min-w-0 flex-1 space-y-2">
              <div className="truncate text-xs text-neutral-500 dark:text-neutral-400">
                {i + 1}. {image.filename || 'Image'} · stored ✓
              </div>
              <div>
                <label htmlFor={`${blockId}-cap-${i}`} className="sr-only">Caption for image {i + 1}</label>
                <input
                  id={`${blockId}-cap-${i}`}
                  value={image.caption ?? ''}
                  onChange={(e) => patchImage(i, { caption: e.target.value })}
                  placeholder="Caption (optional)"
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor={`${blockId}-desc-${i}`} className="sr-only">Description for image {i + 1}</label>
                <input
                  id={`${blockId}-desc-${i}`}
                  value={image.description ?? ''}
                  onChange={(e) => patchImage(i, { description: e.target.value })}
                  placeholder="Description / alt text (optional)"
                  className={inputCls}
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => moveImage(i, -1)} disabled={i === 0} aria-label={`Move image ${i + 1} earlier`} className={ghostBtn}>← Earlier</button>
                <button type="button" onClick={() => moveImage(i, 1)} disabled={i === content.images.length - 1} aria-label={`Move image ${i + 1} later`} className={ghostBtn}>Later →</button>
                <button
                  type="button"
                  aria-label={`Remove image ${i + 1}`}
                  onClick={() => onChange({ ...content, images: content.images.filter((_, j) => j !== i) })}
                  className={dangerBtn}
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        ))}
        {entries.map((entry) => (
          <ProgressBar key={entry.id} entry={entry} onRetry={() => void uploadOne(entry)} onRemove={() => removeEntry(entry)} />
        ))}
      </div>
      {content.images.length === 0 && entries.length === 0 && (
        <p className="text-sm text-neutral-500 dark:text-neutral-400">No images yet. Add one or more — recipients can download the originals, or all of them as a ZIP.</p>
      )}
    </div>
  );
}

/* -------------------------------- Recording ------------------------------- */

function pickMime(candidates: string[]): string {
  if (typeof MediaRecorder === 'undefined') return '';
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) ?? '';
}

function extForMime(mime: string): string {
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('wav')) return 'wav';
  return 'webm';
}

function recorderError(err: unknown, kind: 'microphone' | 'camera'): string {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'SecurityError') {
      return `Permission to use the ${kind} was denied. Allow access in your browser settings, or upload a file instead.`;
    }
    if (err.name === 'NotFoundError' || err.name === 'OverconstrainedError') {
      return `No ${kind} was found on this device. You can upload a file instead.`;
    }
    if (err.name === 'NotReadableError') return `The ${kind} is busy in another app. Close it and try again.`;
  }
  return `Could not start recording. You can upload a file instead.`;
}

interface RecorderState {
  phase: 'idle' | 'recording' | 'recorded';
  seconds: number;
  blob: Blob | null;
  blobUrl: string | null;
  error: string | null;
}

function useRecorder(constraints: MediaStreamConstraints, mimeCandidates: string[], kind: 'microphone' | 'camera') {
  const [state, setState] = useState<RecorderState>({ phase: 'idle', seconds: 0, blob: null, blobUrl: null, error: null });
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);

  const supported =
    typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };

  useEffect(() => () => {
    stopTracks();
    if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    if (!supported) {
      setState((s) => ({ ...s, error: 'Recording is not supported in this browser. Please upload a file instead.' }));
      return;
    }
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = mediaStream;
      setStream(mediaStream);
      chunksRef.current = [];
      const mime = pickMime(mimeCandidates);
      const recorder = new MediaRecorder(mediaStream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime || 'audio/webm' });
        stopTracks();
        setState((s) => ({ ...s, phase: 'recorded', blob, blobUrl: URL.createObjectURL(blob) }));
      };
      recorder.start(250);
      setState({ phase: 'recording', seconds: 0, blob: null, blobUrl: null, error: null });
      timerRef.current = window.setInterval(
        () => setState((s) => ({ ...s, seconds: s.seconds + 1 })),
        1000,
      );
    } catch (err) {
      stopTracks();
      setState((s) => ({ ...s, phase: 'idle', error: recorderError(err, kind) }));
    }
  };

  const stop = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    recorderRef.current?.stop();
  };

  const reset = () => {
    stopTracks();
    setState((s) => {
      if (s.blobUrl) URL.revokeObjectURL(s.blobUrl);
      return { phase: 'idle', seconds: 0, blob: null, blobUrl: null, error: null };
    });
  };

  return { state, stream, supported, start, stop, reset };
}

/* ------------------------------- Audio block ------------------------------ */

export function AudioBlockEditor({
  blockId,
  content,
  onChange,
  reportPending,
}: {
  blockId: string;
  content: AudioContent;
  onChange: (c: AudioContent) => void;
  reportPending: PendingReporter;
}) {
  const [entry, setEntry] = useState<UploadEntry | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRecorder, setShowRecorder] = useState(false);
  const contentRef = useRef(content);
  contentRef.current = content;
  const fileRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const recorder = useRecorder({ audio: true }, ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'], 'microphone');

  const uploadAudio = async (file: File) => {
    const problem = validateFile(file, 'audio');
    if (problem) { setError(problem); return; }
    setError(null);
    const key = `${blockId}:audio`;
    const current: UploadEntry = { id: uid(), file, progress: 0, status: 'uploading', stage: 'Uploading audio' };
    setEntry(current);
    reportPending(key, true);
    try {
      const assetId = await uploadAsset(file, {
        filename: file.name,
        mimeType: file.type || 'audio/webm',
        category: 'audio',
        kind: 'original',
        onProgress: (pct) => setEntry((e) => (e ? { ...e, progress: pct } : e)),
      });
      onChange({
        ...contentRef.current,
        assetId,
        filename: file.name,
        viewUrl: URL.createObjectURL(file),
        downloadUrl: undefined,
        title: contentRef.current.title || file.name.replace(/\.[^.]+$/, ''),
      });
      setEntry(null);
      setShowRecorder(false);
      recorder.reset();
      reportPending(key, false);
    } catch (err) {
      setEntry({ ...current, status: 'failed', error: errorMessage(err, 'Upload failed. Please retry.') });
    }
  };

  const uploadCover = async (file: File) => {
    const problem = validateFile(file, 'image');
    if (problem) { setError(problem); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Cover images must be 5 MB or smaller.'); return; }
    setError(null);
    setCoverBusy(true);
    reportPending(`${blockId}:cover`, true);
    try {
      const coverAssetId = await uploadAsset(file, {
        filename: file.name, mimeType: file.type || 'image/jpeg', category: 'image', kind: 'cover',
      });
      onChange({ ...contentRef.current, coverAssetId, coverUrl: URL.createObjectURL(file) });
    } catch (err) {
      setError(errorMessage(err, 'Cover upload failed. Please retry.'));
    } finally {
      setCoverBusy(false);
      reportPending(`${blockId}:cover`, false);
    }
  };

  const confirmRecording = () => {
    const { blob } = recorder.state;
    if (!blob) return;
    const ext = extForMime(blob.type);
    void uploadAudio(new File([blob], `recording.${ext}`, { type: blob.type || 'audio/webm' }));
  };

  return (
    <div className="space-y-4">
      {content.viewUrl && !entry && (
        <AudioPlayer src={content.viewUrl} title={content.title} description={content.description} coverUrl={content.coverUrl} downloadUrl={content.downloadUrl || content.viewUrl} />
      )}
      {content.assetId && !content.viewUrl && !entry && (
        <p className="text-sm text-neutral-600 dark:text-neutral-300">🎵 {content.filename || 'Audio'} · stored ✓</p>
      )}

      {entry && (
        <ProgressBar
          entry={entry}
          onRetry={() => void uploadAudio(entry.file)}
          onRemove={() => { reportPending(`${blockId}:audio`, false); setEntry(null); }}
        />
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      {!entry && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className={primaryBtn}>
            {content.assetId ? 'Replace audio file' : 'Upload audio'}
          </button>
          <button type="button" onClick={() => setShowRecorder((v) => !v)} aria-expanded={showRecorder} className={ghostBtn}>
            🎙 Record audio
          </button>
          {content.assetId && (
            <button
              type="button"
              className={dangerBtn}
              onClick={() => onChange({ ...content, assetId: undefined, filename: undefined, viewUrl: undefined, downloadUrl: undefined })}
            >
              Remove audio
            </button>
          )}
          <input
            ref={fileRef} type="file" accept="audio/*" className="sr-only" aria-label="Choose an audio file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadAudio(f); e.target.value = ''; }}
          />
        </div>
      )}
      <p className="text-xs text-neutral-500 dark:text-neutral-400">Audio files up to 50 MB. The original file is kept for download.</p>

      {showRecorder && !entry && (
        <div className="rounded-xl border border-neutral-200 p-4 dark:border-neutral-700">
          {!recorder.supported && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">Recording is not supported in this browser. Please upload an audio file instead.</p>
          )}
          {recorder.state.error && <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-400">{recorder.state.error}</p>}
          {recorder.state.phase === 'idle' && recorder.supported && (
            <button type="button" onClick={() => void recorder.start()} className={primaryBtn}>● Start recording</button>
          )}
          {recorder.state.phase === 'recording' && (
            <div className="flex flex-wrap items-center gap-3">
              <span role="status" className="flex items-center gap-2 font-medium text-red-700 dark:text-red-400">
                <span aria-hidden="true" className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600" />
                Recording… {formatTime(recorder.state.seconds)}
              </span>
              <button type="button" onClick={recorder.stop} className={primaryBtn}>■ Stop</button>
            </div>
          )}
          {recorder.state.phase === 'recorded' && recorder.state.blobUrl && (
            <div className="space-y-3">
              <p className="text-sm text-neutral-600 dark:text-neutral-300">Recorded {formatTime(recorder.state.seconds)}. Listen, then use it or retake.</p>
              <audio src={recorder.state.blobUrl} controls className="w-full" aria-label="Recording preview" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={confirmRecording} className={primaryBtn}>Use this recording</button>
                <button type="button" onClick={() => { recorder.reset(); void recorder.start(); }} className={ghostBtn}>Retake</button>
                <button type="button" onClick={() => { recorder.reset(); setShowRecorder(false); }} className={ghostBtn}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${blockId}-atitle`} className={labelCls}>Title</label>
          <input id={`${blockId}-atitle`} value={content.title ?? ''} onChange={(e) => onChange({ ...content, title: e.target.value })} placeholder="Audio title" className={inputCls} />
        </div>
        <div>
          <label htmlFor={`${blockId}-adesc`} className={labelCls}>Description</label>
          <input id={`${blockId}-adesc`} value={content.description ?? ''} onChange={(e) => onChange({ ...content, description: e.target.value })} placeholder="Short description (optional)" className={inputCls} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {content.coverUrl && <img src={content.coverUrl} alt="Audio cover" className="h-14 w-14 rounded-lg object-cover" />}
        <button type="button" onClick={() => coverRef.current?.click()} disabled={coverBusy} className={ghostBtn}>
          {coverBusy ? 'Uploading cover…' : content.coverAssetId ? 'Replace cover image' : 'Add cover image'}
        </button>
        {content.coverAssetId && (
          <button type="button" className={dangerBtn} onClick={() => onChange({ ...content, coverAssetId: undefined, coverUrl: undefined })}>
            Remove cover
          </button>
        )}
        <input
          ref={coverRef} type="file" accept="image/*" className="sr-only" aria-label="Choose a cover image"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadCover(f); e.target.value = ''; }}
        />
      </div>
    </div>
  );
}

/* ------------------------------- Video block ------------------------------ */

export function VideoBlockEditor({
  blockId,
  content,
  onChange,
  reportPending,
}: {
  blockId: string;
  content: VideoContent;
  onChange: (c: VideoContent) => void;
  reportPending: PendingReporter;
}) {
  const [entry, setEntry] = useState<UploadEntry | null>(null);
  const [posterBusy, setPosterBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRecorder, setShowRecorder] = useState(false);
  const contentRef = useRef(content);
  contentRef.current = content;
  const fileRef = useRef<HTMLInputElement>(null);
  const posterRef = useRef<HTMLInputElement>(null);
  const liveRef = useRef<HTMLVideoElement>(null);
  const recorder = useRecorder(
    { video: { facingMode: 'environment' }, audio: true },
    ['video/webm;codecs=vp9,opus', 'video/webm', 'video/mp4'],
    'camera',
  );

  useEffect(() => {
    if (liveRef.current && recorder.stream) {
      liveRef.current.srcObject = recorder.stream;
      void liveRef.current.play().catch(() => undefined);
    }
  }, [recorder.stream, recorder.state.phase]);

  const uploadVideo = async (file: File) => {
    const problem = validateFile(file, 'video');
    if (problem) { setError(problem); return; }
    setError(null);
    const key = `${blockId}:video`;
    const current: UploadEntry = { id: uid(), file, progress: 0, status: 'uploading', stage: 'Uploading video' };
    setEntry(current);
    reportPending(key, true);
    try {
      const assetId = await uploadAsset(file, {
        filename: file.name,
        mimeType: file.type || 'video/webm',
        category: 'video',
        kind: 'original',
        onProgress: (pct) => setEntry((e) => (e ? { ...e, progress: pct } : e)),
      });
      onChange({
        ...contentRef.current,
        assetId,
        filename: file.name,
        viewUrl: URL.createObjectURL(file),
        downloadUrl: undefined,
        title: contentRef.current.title || file.name.replace(/\.[^.]+$/, ''),
      });
      setEntry(null);
      setShowRecorder(false);
      recorder.reset();
      reportPending(key, false);
    } catch (err) {
      setEntry({ ...current, status: 'failed', error: errorMessage(err, 'Upload failed. Please retry.') });
    }
  };

  const savePoster = async (file: File) => {
    setPosterBusy(true);
    reportPending(`${blockId}:poster`, true);
    try {
      const posterAssetId = await uploadAsset(file, {
        filename: file.name, mimeType: file.type || 'image/jpeg', category: 'image', kind: 'poster',
      });
      onChange({ ...contentRef.current, posterAssetId, posterUrl: URL.createObjectURL(file) });
    } catch (err) {
      setError(errorMessage(err, 'Poster upload failed. Please retry.'));
    } finally {
      setPosterBusy(false);
      reportPending(`${blockId}:poster`, false);
    }
  };

  const capturePoster = async () => {
    const src = contentRef.current.viewUrl;
    if (!src) return;
    setError(null);
    setPosterBusy(true);
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.crossOrigin = 'anonymous';
      video.src = src;
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('load'));
      });
      video.currentTime = Math.min(1, (video.duration || 2) / 2);
      await new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error('seek'));
        window.setTimeout(resolve, 3000);
      });
      const canvas = document.createElement('canvas');
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const scale = Math.min(1, 1280 / vw);
      canvas.width = Math.round(vw * scale);
      canvas.height = Math.round(vh * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
      if (!blob) throw new Error('blob');
      await savePoster(new File([blob], 'poster.jpg', { type: 'image/jpeg' }));
    } catch {
      setPosterBusy(false);
      setError('Could not capture a frame from this video. You can upload a thumbnail image instead.');
    }
  };

  const confirmRecording = () => {
    const { blob } = recorder.state;
    if (!blob) return;
    const ext = extForMime(blob.type);
    void uploadVideo(new File([blob], `recording.${ext}`, { type: blob.type || 'video/webm' }));
  };

  return (
    <div className="space-y-4">
      {content.viewUrl && !entry && (
        <VideoPlayer src={content.viewUrl} title={content.title} description={content.description} posterUrl={content.posterUrl} downloadUrl={content.downloadUrl || content.viewUrl} />
      )}
      {content.assetId && !content.viewUrl && !entry && (
        <p className="text-sm text-neutral-600 dark:text-neutral-300">🎬 {content.filename || 'Video'} · stored ✓</p>
      )}

      {entry && (
        <ProgressBar
          entry={entry}
          onRetry={() => void uploadVideo(entry.file)}
          onRemove={() => { reportPending(`${blockId}:video`, false); setEntry(null); }}
        />
      )}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}

      {!entry && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className={primaryBtn}>
            {content.assetId ? 'Replace video file' : 'Upload video'}
          </button>
          <button type="button" onClick={() => setShowRecorder((v) => !v)} aria-expanded={showRecorder} className={ghostBtn}>
            🎥 Record video
          </button>
          {content.assetId && (
            <button
              type="button"
              className={dangerBtn}
              onClick={() => onChange({ ...content, assetId: undefined, filename: undefined, viewUrl: undefined, downloadUrl: undefined })}
            >
              Remove video
            </button>
          )}
          <input
            ref={fileRef} type="file" accept="video/*" className="sr-only" aria-label="Choose a video file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadVideo(f); e.target.value = ''; }}
          />
        </div>
      )}
      <p className="text-xs text-neutral-500 dark:text-neutral-400">Video files up to 200 MB. The original file is kept for download.</p>

      {showRecorder && !entry && (
        <div className="space-y-3 rounded-xl border border-neutral-200 p-4 dark:border-neutral-700">
          {!recorder.supported && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">Video recording is not supported in this browser. Please upload a video file instead.</p>
          )}
          {recorder.state.error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{recorder.state.error}</p>}
          {recorder.state.phase === 'idle' && recorder.supported && (
            <button type="button" onClick={() => void recorder.start()} className={primaryBtn}>● Start camera &amp; record</button>
          )}
          {recorder.state.phase === 'recording' && (
            <>
              <video ref={liveRef} muted playsInline aria-label="Camera preview" className="aspect-video w-full rounded-xl bg-black object-cover" />
              <div className="flex flex-wrap items-center gap-3">
                <span role="status" className="flex items-center gap-2 font-medium text-red-700 dark:text-red-400">
                  <span aria-hidden="true" className="inline-block h-3 w-3 animate-pulse rounded-full bg-red-600" />
                  Recording… {formatTime(recorder.state.seconds)}
                </span>
                <button type="button" onClick={recorder.stop} className={primaryBtn}>■ Stop</button>
              </div>
            </>
          )}
          {recorder.state.phase === 'recorded' && recorder.state.blobUrl && (
            <>
              <video src={recorder.state.blobUrl} controls playsInline aria-label="Recording preview" className="aspect-video w-full rounded-xl bg-black object-contain" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={confirmRecording} className={primaryBtn}>Use this recording</button>
                <button type="button" onClick={() => { recorder.reset(); void recorder.start(); }} className={ghostBtn}>Retake</button>
                <button type="button" onClick={() => { recorder.reset(); setShowRecorder(false); }} className={ghostBtn}>Cancel</button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${blockId}-vtitle`} className={labelCls}>Title</label>
          <input id={`${blockId}-vtitle`} value={content.title ?? ''} onChange={(e) => onChange({ ...content, title: e.target.value })} placeholder="Video title" className={inputCls} />
        </div>
        <div>
          <label htmlFor={`${blockId}-vdesc`} className={labelCls}>Description</label>
          <input id={`${blockId}-vdesc`} value={content.description ?? ''} onChange={(e) => onChange({ ...content, description: e.target.value })} placeholder="Short description (optional)" className={inputCls} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {content.posterUrl && <img src={content.posterUrl} alt="Video poster" className="h-14 w-24 rounded-lg object-cover" />}
        {content.viewUrl && (
          <button type="button" onClick={() => void capturePoster()} disabled={posterBusy} className={ghostBtn}>
            {posterBusy ? 'Working…' : 'Capture poster from video'}
          </button>
        )}
        <button type="button" onClick={() => posterRef.current?.click()} disabled={posterBusy} className={ghostBtn}>
          {content.posterAssetId ? 'Replace thumbnail' : 'Upload thumbnail'}
        </button>
        {content.posterAssetId && (
          <button type="button" className={dangerBtn} onClick={() => onChange({ ...content, posterAssetId: undefined, posterUrl: undefined })}>
            Remove thumbnail
          </button>
        )}
        <input
          ref={posterRef} type="file" accept="image/*" className="sr-only" aria-label="Choose a thumbnail image"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) {
            const problem = validateFile(f, 'image');
            if (problem) setError(problem);
            else if (f.size > 5 * 1024 * 1024) setError('Thumbnail images must be 5 MB or smaller.');
            else void savePoster(f);
          } e.target.value = ''; }}
        />
      </div>
    </div>
  );
}
