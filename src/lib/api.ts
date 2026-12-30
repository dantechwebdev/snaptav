export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, data: Record<string, unknown>) {
    super(typeof data.error === 'string' ? data.error : `Request failed (${status})`);
    this.status = status;
    this.data = data;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try { data = JSON.parse(text) as Record<string, unknown>; } catch { data = { error: text }; }
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please log in again.';
    if (err.status === 413) return 'That file is too large.';
    return err.message || fallback;
  }
  if (err instanceof TypeError) return 'Network error. Check your connection and try again.';
  if (err instanceof Error) return err.message;
  return fallback;
}

export const SIZE_CAPS = {
  image: 20 * 1024 * 1024,
  audio: 50 * 1024 * 1024,
  video: 200 * 1024 * 1024,
} as const;
export type MediaCategory = keyof typeof SIZE_CAPS;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Mirrors the server allowlist so unsupported files fail fast with a clear message. */
export const MIME_ALLOW: Record<MediaCategory, string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/aac', 'audio/flac', 'audio/x-flac'],
  video: ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'],
};
const SUPPORTED_LABEL: Record<MediaCategory, string> = {
  image: 'JPEG, PNG, WebP, GIF, AVIF or HEIC',
  audio: 'MP3, M4A, WAV, OGG, WebM, AAC or FLAC',
  video: 'MP4, WebM, MOV or M4V',
};

export function validateFile(file: File, category: MediaCategory): string | null {
  const mime = (file.type || '').toLowerCase().split(';')[0].trim();
  if (!MIME_ALLOW[category].includes(mime)) {
    return `"${file.name}" is not a supported ${category} format. Supported: ${SUPPORTED_LABEL[category]}.`;
  }
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > SIZE_CAPS[category]) {
    return `"${file.name}" is ${formatBytes(file.size)}. The limit for ${category} files is ${formatBytes(SIZE_CAPS[category])}.`;
  }
  return null;
}

type PresignResponse = { assetId: string; uploadUrl: string; storageKey: string };

function putWithProgress(url: string, file: Blob, mimeType: string, onProgress?: (pct: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    if (mimeType) xhr.setRequestHeader('Content-Type', mimeType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload failed (${xhr.status}). Please retry.`));
    };
    xhr.onerror = () => reject(new Error('Upload failed due to a network error. Please retry.'));
    xhr.onabort = () => reject(new Error('Upload was cancelled.'));
    xhr.send(file);
  });
}

/**
 * Full upload flow: presign -> PUT directly to storage with progress -> confirm.
 * Returns the confirmed assetId.
 */
export async function uploadAsset(
  file: File | Blob,
  opts: {
    filename: string;
    mimeType: string;
    category: MediaCategory;
    kind: 'original' | 'derivative' | 'thumbnail' | 'poster' | 'cover';
    onProgress?: (pct: number) => void;
  },
): Promise<string> {
  // Strip codec parameters (e.g. "audio/webm;codecs=opus"): the presigned URL
  // is signed for the bare MIME type, and the PUT header must match it exactly.
  const mimeType = opts.mimeType.toLowerCase().split(';')[0].trim();
  const presign = await api<PresignResponse>('/api/media/presign', {
    method: 'POST',
    body: JSON.stringify({
      filename: opts.filename,
      mimeType,
      size: file.size,
      category: opts.category,
      kind: opts.kind,
    }),
  });
  await putWithProgress(presign.uploadUrl, file, mimeType, opts.onProgress);
  await api(`/api/media/${presign.assetId}/confirm`, { method: 'POST', body: '{}' });
  return presign.assetId;
}

/**
 * Create a downscaled JPEG derivative (max 1600px) for an image file.
 * Returns null when the image is already small or anything fails —
 * the original is always uploaded unchanged regardless.
 */
export async function makeImageDerivative(file: File): Promise<File | null> {
  try {
    if (file.size < 400 * 1024) return null; // already small
    const bitmap = await createImageBitmap(file).catch(() => null);
    let width: number, height: number;
    let source: CanvasImageSource;
    let objectUrl: string | null = null;
    if (bitmap) {
      width = bitmap.width; height = bitmap.height; source = bitmap;
    } else {
      objectUrl = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objectUrl as string;
      });
      width = img.naturalWidth; height = img.naturalHeight; source = img;
    }
    const max = 1600;
    if (Math.max(width, height) <= max) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      return null;
    }
    const scale = max / Math.max(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || blob.size > 5 * 1024 * 1024) return null; // server derivative cap
    const base = file.name.replace(/\.[^.]+$/, '') || 'image';
    return new File([blob], `${base}-web.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
