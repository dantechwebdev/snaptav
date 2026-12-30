import crypto from 'node:crypto';

export type Lifespan = '1h' | '24h' | '3d' | '7d' | '30d' | 'permanent';
export type BlockType = 'text' | 'image' | 'audio' | 'video';
export type PubStatus = 'draft' | 'published' | 'revoked' | 'deleted';
export type Category = 'image' | 'audio' | 'video';
export const TEMPLATE_IDS = ['blank', 'cv-professional', 'cv-modern', 'article', 'project-showcase', 'event-invitation'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];
export type MediaKind = 'original' | 'derivative' | 'thumbnail' | 'poster' | 'cover';

export interface Block { id: string; type: BlockType; position: number; content: any }

export const LIFESPANS: Record<Lifespan, number | null> = {
  '1h': 3600e3, '24h': 86400e3, '3d': 3 * 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3, permanent: null,
};
export function computeExpiry(lifespan: Lifespan, from = new Date()): string | null {
  const ms = LIFESPANS[lifespan];
  return ms === null ? null : new Date(from.getTime() + ms).toISOString();
}
export function isExpired(p: { status: string; expiresAt: string | null }, now = new Date()): boolean {
  return p.status === 'published' && !!p.expiresAt && new Date(p.expiresAt).getTime() <= now.getTime();
}
export function isLive(p: { status: string; expiresAt: string | null }, now = new Date()): boolean {
  return p.status === 'published' && !isExpired(p, now);
}
export function generatePublicId(): string {
  return crypto.randomBytes(18).toString('base64url'); // 24 chars, url-safe
}
export function sha256(s: string): string { return crypto.createHash('sha256').update(s).digest('hex'); }

export function sanitizeFilename(name: string): string {
  const base = String(name || 'file').split(/[\\/]/).pop() || 'file';
  let clean = base.normalize('NFKD').replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 120);
  if (!clean || clean === '.' ) clean = 'file';
  return clean;
}
export function dedupeFilenames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const count = (seen.get(n.toLowerCase()) || 0) + 1;
    seen.set(n.toLowerCase(), count);
    if (count === 1) return n;
    const dot = n.lastIndexOf('.');
    return dot > 0 ? `${n.slice(0, dot)}-${count}${n.slice(dot)}` : `${n}-${count}`;
  });
}
export function slugify(s: string): string {
  return (s || 'gallery').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'gallery';
}
export function escapeHtml(s: string): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const MIME_ALLOW: Record<Category, string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/aac', 'audio/flac', 'audio/x-flac'],
  video: ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'],
};
export const SIZE_CAPS: Record<Category, number> = {
  image: 20 * 1024 * 1024, audio: 50 * 1024 * 1024, video: 200 * 1024 * 1024,
};
const BAD_EXT = /\.(exe|sh|bat|cmd|com|scr|msi|dll|js|mjs|html?|svg|php|py|rb|jar|apk|dmg|pkg)$/i;

export function validateUpload(input: { filename: string; mimeType: string; size: number; category: string; kind: string }):
  { ok: true; category: Category; kind: MediaKind; mimeType: string } | { ok: false; error: string } {
  const { filename, size } = input;
  const mimeType = String(input.mimeType || '').toLowerCase().split(';')[0].trim();
  const category = input.category as Category;
  const kind = input.kind as MediaKind;
  if (!['image', 'audio', 'video'].includes(category)) return { ok: false, error: 'Invalid category' };
  if (!['original', 'derivative', 'thumbnail', 'poster', 'cover'].includes(kind)) return { ok: false, error: 'Invalid kind' };
  if (!filename || typeof filename !== 'string' || filename.length > 255) return { ok: false, error: 'Invalid filename' };
  if (BAD_EXT.test(filename.trim())) return { ok: false, error: 'File type not allowed' };
  if (!Number.isInteger(size) || size <= 0) return { ok: false, error: 'Invalid size' };
  if (kind !== 'original') {
    if (category !== 'image' || !MIME_ALLOW.image.includes(mimeType)) return { ok: false, error: 'Derivatives must be images' };
    if (size > 5 * 1024 * 1024) return { ok: false, error: 'File too large' };
  } else {
    if (!MIME_ALLOW[category].includes(mimeType)) return { ok: false, error: 'File type not allowed for category' };
    if (size > SIZE_CAPS[category]) return { ok: false, error: 'File too large' };
  }
  return { ok: true, category, kind, mimeType };
}

// ---- Block sanitisation ----
const str = (v: any, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
function sanitizeSpan(v: any): any | null {
  if (!v || typeof v !== 'object' || typeof v.text !== 'string') return null;
  const span: any = { text: v.text.slice(0, 10000) };
  if (v.bold === true) span.bold = true;
  if (v.italic === true) span.italic = true;
  if (v.underline === true) span.underline = true;
  if (typeof v.href === 'string' && v.href.length <= 2048) {
    try {
      const u = new URL(v.href);
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) span.href = v.href;
    } catch { /* strip */ }
  }
  return span;
}
const sanitizeSpans = (v: any) => (Array.isArray(v) ? v.slice(0, 200).map(sanitizeSpan).filter(Boolean) : []);
const align = (v: any) => (['left', 'center', 'right'].includes(v) ? { align: v } : {});

function sanitizeTextContent(c: any): any {
  const nodesIn = Array.isArray(c?.nodes) ? c.nodes.slice(0, 500) : [];
  const nodes: any[] = [];
  for (const n of nodesIn) {
    if (!n || typeof n !== 'object') continue;
    if (n.kind === 'heading') nodes.push({ kind: 'heading', level: [1, 2, 3].includes(n.level) ? n.level : 2, ...align(n.align), spans: sanitizeSpans(n.spans) });
    else if (n.kind === 'paragraph' || n.kind === 'quote') nodes.push({ kind: n.kind, ...align(n.align), spans: sanitizeSpans(n.spans) });
    else if (n.kind === 'list') nodes.push({ kind: 'list', ordered: n.ordered === true, items: (Array.isArray(n.items) ? n.items.slice(0, 200) : []).map(sanitizeSpans) });
    // unknown kinds dropped
  }
  return { nodes };
}
function sanitizeImageContent(c: any): any {
  const layout = ['grid', 'carousel', 'stack'].includes(c?.layout) ? c.layout : 'grid';
  const images = (Array.isArray(c?.images) ? c.images.slice(0, 100) : [])
    .filter((i: any) => i && typeof i.assetId === 'string' && i.assetId)
    .map((i: any) => {
      const out: any = { assetId: i.assetId.slice(0, 128) };
      if (typeof i.derivativeAssetId === 'string' && i.derivativeAssetId) out.derivativeAssetId = i.derivativeAssetId.slice(0, 128);
      const cap = str(i.caption, 500); if (cap !== undefined) out.caption = cap;
      const d = str(i.description, 2000); if (d !== undefined) out.description = d;
      const f = str(i.filename, 255); if (f !== undefined) out.filename = f;
      return out;
    });
  return c?.role === 'profile' ? { layout, role: 'profile', images } : { layout, images };
}
function sanitizeAvContent(c: any, extraKey: 'coverAssetId' | 'posterAssetId'): any {
  const out: any = {};
  if (typeof c?.assetId === 'string' && c.assetId) out.assetId = c.assetId.slice(0, 128);
  if (typeof c?.[extraKey] === 'string' && c[extraKey]) out[extraKey] = c[extraKey].slice(0, 128);
  const t = str(c?.title, 300); if (t !== undefined) out.title = t;
  const d = str(c?.description, 2000); if (d !== undefined) out.description = d;
  const f = str(c?.filename, 255); if (f !== undefined) out.filename = f;
  return out;
}

export function sanitizeBlocks(input: any): { ok: true; blocks: Block[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: 'blocks must be an array' };
  if (input.length > 200) return { ok: false, error: 'Too many blocks' };
  const seen = new Set<string>();
  const blocks: Block[] = [];
  for (let idx = 0; idx < input.length; idx++) {
    const b = input[idx];
    if (!b || typeof b !== 'object' || !['text', 'image', 'audio', 'video'].includes(b.type)) {
      return { ok: false, error: 'Invalid block type' };
    }
    let id = typeof b.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(b.id) ? b.id : crypto.randomUUID();
    if (seen.has(id)) id = crypto.randomUUID();
    seen.add(id);
    const content = b.type === 'text' ? sanitizeTextContent(b.content)
      : b.type === 'image' ? sanitizeImageContent(b.content)
      : b.type === 'audio' ? sanitizeAvContent(b.content, 'coverAssetId')
      : sanitizeAvContent(b.content, 'posterAssetId');
    blocks.push({ id, type: b.type, position: idx, content });
  }
  return { ok: true, blocks };
}

export interface ReferencedAssets { originals: Map<string, Category>; images: Set<string>; all: Set<string> }
export function referencedAssets(blocks: Block[]): ReferencedAssets {
  const originals = new Map<string, Category>(); const images = new Set<string>(); const all = new Set<string>();
  for (const b of blocks) {
    const c = b.content || {};
    if (b.type === 'image') for (const i of c.images || []) {
      originals.set(i.assetId, 'image'); all.add(i.assetId);
      if (i.derivativeAssetId) { images.add(i.derivativeAssetId); all.add(i.derivativeAssetId); }
    } else if (b.type === 'audio' || b.type === 'video') {
      if (c.assetId) { originals.set(c.assetId, b.type); all.add(c.assetId); }
      const extra = b.type === 'audio' ? c.coverAssetId : c.posterAssetId;
      if (extra) { images.add(extra); all.add(extra); }
    }
  }
  return { originals, images, all };
}

export function blockHasContent(b: Block): boolean {
  const c = b.content || {};
  if (b.type === 'text') return (c.nodes || []).some((n: any) =>
    n.kind === 'list' ? (n.items || []).some((item: any[]) => item.some((s) => s.text?.trim()))
      : (n.spans || []).some((s: any) => s.text?.trim()));
  if (b.type === 'image') return (c.images || []).length > 0;
  return !!c.assetId;
}
