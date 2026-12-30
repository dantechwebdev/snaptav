import express, { type Request, type Response, type NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import archiver from 'archiver';
import { z } from 'zod';
import type { Store, Publication, MediaAsset } from './store.js';
import type { Storage } from './storage.js';
import {
  sanitizeBlocks, referencedAssets, blockHasContent, validateUpload, sanitizeFilename,
  generatePublicId, computeExpiry, isLive, isExpired, sha256, escapeHtml, slugify, dedupeFilenames,
  TEMPLATE_IDS, type Block, type Lifespan, type TemplateId,
} from './logic.js';

export interface Mailer { sendReset(email: string, token: string, link: string): Promise<void> }
export interface AppOptions {
  store: Store; storage: Storage; secret: string; appUrl?: string;
  secureCookies?: boolean; mailer?: Mailer | null;
  fetchIndexHtml?: (host: string) => Promise<string>;
}

const COOKIE = 'snaptav_session';
const dummyHash = bcrypt.hashSync('dummy-password-for-timing', 10);

export function createApp(opts: AppOptions) {
  const { store, storage } = opts;
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: opts.appUrl ? [opts.appUrl] : false, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // In-memory auth rate limit (per instance; note: not shared across serverless instances).
  const hits = new Map<string, { count: number; resetAt: number }>();
  const rateLimit = (max: number) => (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt < now) hits.set(key, { count: 1, resetAt: now + 15 * 60e3 });
    else if (++entry.count > max) return res.status(429).json({ error: 'Too many attempts, try again later' });
    next();
  };

  const err = (res: Response, status: number, error: string, extra: any = {}) => res.status(status).json({ error, ...extra });
  const wrap = (fn: (req: Request, res: Response) => Promise<any>) => (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

  function setCookie(res: Response, userId: string) {
    const token = jwt.sign({ sub: userId }, opts.secret, { expiresIn: '30d' });
    res.cookie(COOKIE, token, {
      httpOnly: true, secure: !!opts.secureCookies, sameSite: 'lax', path: '/',
      maxAge: 30 * 24 * 3600e3,
    });
  }
  function authUserId(req: Request): string | null {
    const token = (req as any).cookies?.[COOKIE];
    if (!token) return null;
    try { const p = jwt.verify(token, opts.secret) as any; return typeof p.sub === 'string' ? p.sub : null; }
    catch { return null; }
  }
  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const uid = authUserId(req);
    if (!uid) return err(res, 401, 'Not signed in');
    (req as any).userId = uid; next();
  };
  const uid = (req: Request) => (req as any).userId as string;
  const publicUser = (u: { id: string; email: string; name: string | null }) => ({ id: u.id, email: u.email, name: u.name });

  function serializePub(p: Publication, blocks?: Block[]) {
    const out: any = {
      id: p.id, title: p.title, description: p.description, templateId: p.templateId ?? 'blank',
      status: isExpired(p) ? 'expired' : p.status,
      publicId: p.publicId, lifespan: p.lifespan, expiresAt: p.expiresAt,
      publishedAt: p.publishedAt, createdAt: p.createdAt, updatedAt: p.updatedAt, version: p.version,
    };
    if (blocks) out.blocks = blocks;
    return out;
  }

  /** Inject view/download URLs into copies of blocks. mode: 'owner' | 'public' */
  async function resolveBlocks(blocks: Block[], mode: 'owner' | 'public', publicId?: string): Promise<Block[]> {
    const refs = referencedAssets(blocks);
    const assets = new Map((await store.getMediaByIds([...refs.all])).map((a) => [a.id, a]));
    const viewUrl = async (assetId?: string): Promise<string | undefined> => {
      if (!assetId) return undefined;
      if (mode === 'owner') return `/api/media/${assetId}/view`;
      const a = assets.get(assetId);
      if (!a || a.status !== 'stored' || !storage.configured) return undefined;
      try { return await storage.presignGet(a.storageKey, { disposition: 'inline', contentType: a.mimeType, expiresIn: 3600 }); }
      catch { return undefined; }
    };
    const downloadUrl = (assetId?: string) => !assetId ? undefined
      : mode === 'owner' ? `/api/media/${assetId}/download` : `/api/public/${publicId}/media/${assetId}/download`;
    const out: Block[] = [];
    for (const b of blocks) {
      const content = structuredClone(b.content);
      if (b.type === 'image') {
        for (const img of content.images || []) {
          img.viewUrl = await viewUrl(img.derivativeAssetId || img.assetId);
          img.downloadUrl = downloadUrl(img.assetId);
          if (!img.filename) img.filename = assets.get(img.assetId)?.originalFilename;
        }
      } else if (b.type === 'audio' || b.type === 'video') {
        if (content.assetId) {
          content.viewUrl = await viewUrl(content.assetId);
          content.downloadUrl = downloadUrl(content.assetId);
          if (!content.filename) content.filename = assets.get(content.assetId)?.originalFilename;
        }
        const extraId = b.type === 'audio' ? content.coverAssetId : content.posterAssetId;
        if (extraId) content[b.type === 'audio' ? 'coverUrl' : 'posterUrl'] = await viewUrl(extraId);
      }
      out.push({ ...b, content });
    }
    return out;
  }

  async function ownPublication(req: Request, res: Response): Promise<Publication | null> {
    const p = await store.getPublication(req.params.id);
    if (!p || p.ownerId !== uid(req) || p.status === 'deleted') { err(res, 404, 'Not found'); return null; }
    return p;
  }
  /** Returns live publication or sends 404/410 and returns null. */
  async function livePublication(res: Response, publicId: string): Promise<Publication | null> {
    const p = await store.getPublicationByPublicId(publicId);
    if (!p || p.status === 'deleted' || p.status === 'draft') { err(res, 404, 'Not found'); return null; }
    if (p.status === 'revoked') { err(res, 410, 'revoked'); return null; }
    if (isExpired(p)) { err(res, 410, 'expired'); return null; }
    if (!isLive(p)) { err(res, 404, 'Not found'); return null; }
    return p;
  }

  const router = express.Router();

  // ---------- Health & OG shell ----------
  router.get('/health', wrap(async (_req, res) => {
    let db = false;
    try { db = await store.health(); } catch { db = false; }
    res.json({ ok: true, db, storageConfigured: storage.configured });
  }));

  const ogHandler = wrap(async (req, res) => {
    const publicId = (typeof req.params.publicId === 'string' && req.params.publicId) || (typeof req.query.__og === 'string' ? req.query.__og : null);
    const host = req.get('host') || '';
    const base = opts.appUrl || `https://${host}`;
    let title = 'SnaPTAV';
    let description = 'Share Picture Text Audio Video';
    let image: string | null = null;
    let url = base;
    if (publicId) {
      url = `${base}/p/${encodeURIComponent(publicId)}`;
      const p = await store.getPublicationByPublicId(publicId).catch(() => null);
      if (p && isLive(p)) {
        title = p.title || 'SnaPTAV';
        description = (p.description || description).slice(0, 200);
        const blocks = await store.getBlocks(p.id);
        for (const b of blocks) {
          if (b.type === 'image' && b.content.images?.length) {
            const first = b.content.images[0];
            const asset = await store.getMedia(first.derivativeAssetId || first.assetId);
            if (asset && asset.status === 'stored' && storage.configured) {
              try { image = await storage.presignGet(asset.storageKey, { disposition: 'inline', contentType: asset.mimeType, expiresIn: 86400 }); } catch { /* generic */ }
            }
            break;
          }
        }
      }
    }
    let html: string;
    try {
      html = opts.fetchIndexHtml ? await opts.fetchIndexHtml(host)
        : await (await fetch(`https://${host}/index.html`)).text();
      if (!html.includes('<head')) throw new Error('bad shell');
    } catch {
      html = '<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>';
    }
    const meta = [
      `<title>${escapeHtml(title)}</title>`,
      `<meta name="description" content="${escapeHtml(description)}">`,
      `<meta property="og:title" content="${escapeHtml(title)}">`,
      `<meta property="og:description" content="${escapeHtml(description)}">`,
      `<meta property="og:type" content="article">`,
      `<meta property="og:url" content="${escapeHtml(url)}">`,
      image ? `<meta property="og:image" content="${escapeHtml(image)}">` : '',
      `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
      `<meta name="twitter:title" content="${escapeHtml(title)}">`,
      `<meta name="twitter:description" content="${escapeHtml(description)}">`,
      image ? `<meta name="twitter:image" content="${escapeHtml(image)}">` : '',
    ].join('');
    html = html.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta[^>]+name=["']description["'][^>]*>/i, '');
    html = html.replace(/<head([^>]*)>/i, `<head$1>${meta}`);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(html);
  });
  router.get('/index', ogHandler);
  router.get('/p/:publicId', ogHandler);

  // ---------- Auth ----------
  const emailSchema = z.string().trim().toLowerCase().email().max(254);
  const passwordSchema = z.string().min(8).max(200);

  router.post('/auth/register', rateLimit(100), wrap(async (req, res) => {
    const parsed = z.object({ email: emailSchema, password: passwordSchema, name: z.string().trim().max(100).optional() }).safeParse(req.body);
    if (!parsed.success) return err(res, 400, 'Invalid email or password (password must be at least 8 characters)');
    const { email, password, name } = parsed.data;
    if (await store.getUserByEmail(email)) return err(res, 409, 'Unable to register with those details');
    const user = { id: crypto.randomUUID(), email, name: name || null, passwordHash: await bcrypt.hash(password, 10), createdAt: new Date().toISOString() };
    try { await store.createUser(user); }
    catch (e: any) { if (e?.code === '23505') return err(res, 409, 'Unable to register with those details'); throw e; }
    setCookie(res, user.id);
    res.status(201).json({ user: publicUser(user) });
  }));

  router.post('/auth/login', rateLimit(100), wrap(async (req, res) => {
    const parsed = z.object({ email: emailSchema, password: z.string().max(200) }).safeParse(req.body);
    if (!parsed.success) return err(res, 401, 'Invalid email or password');
    const user = await store.getUserByEmail(parsed.data.email);
    const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash || dummyHash);
    if (!user || !ok) return err(res, 401, 'Invalid email or password');
    setCookie(res, user.id);
    res.json({ user: publicUser(user) });
  }));

  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE, { httpOnly: true, secure: !!opts.secureCookies, sameSite: 'lax', path: '/' });
    res.json({ ok: true });
  });

  router.get('/auth/me', wrap(async (req, res) => {
    const id = authUserId(req);
    const user = id ? await store.getUserById(id) : null;
    if (!user) return err(res, 401, 'Not signed in');
    res.json({ user: publicUser(user) });
  }));

  router.post('/auth/forgot', rateLimit(100), wrap(async (req, res) => {
    const parsed = z.object({ email: emailSchema }).safeParse(req.body);
    if (parsed.success) {
      const user = await store.getUserByEmail(parsed.data.email);
      if (user) {
        const token = crypto.randomBytes(32).toString('base64url');
        await store.createPasswordReset({
          id: crypto.randomUUID(), userId: user.id, tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + 3600e3).toISOString(), usedAt: null,
        });
        if (opts.mailer) {
          const link = `${opts.appUrl || ''}/reset-password?token=${encodeURIComponent(token)}`;
          try { await opts.mailer.sendReset(user.email, token, link); } catch { /* still ok: enumeration-safe */ }
        }
      }
    }
    res.json({ ok: true });
  }));

  router.post('/auth/reset', rateLimit(100), wrap(async (req, res) => {
    const parsed = z.object({ token: z.string().min(10).max(200), password: passwordSchema }).safeParse(req.body);
    if (!parsed.success) return err(res, 400, 'Invalid or expired reset link');
    const ok = await store.consumePasswordReset(sha256(parsed.data.token), await bcrypt.hash(parsed.data.password, 10), new Date());
    if (!ok) return err(res, 400, 'Invalid or expired reset link');
    res.json({ ok: true });
  }));

  // ---------- Publications (owner) ----------
  router.get('/publications', requireAuth, wrap(async (req, res) => {
    const pubs = await store.listPublications(uid(req));
    res.json({ publications: pubs.map((p) => serializePub(p)) });
  }));

  router.post('/publications', requireAuth, wrap(async (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.slice(0, 300) : '';
    const templateParsed = z.enum(TEMPLATE_IDS).optional().safeParse(req.body?.templateId);
    if (!templateParsed.success) return err(res, 400, 'Invalid templateId');
    const now = new Date().toISOString();
    const p: Publication = {
      id: crypto.randomUUID(), ownerId: uid(req), publicId: null, title, description: null, templateId: templateParsed.data ?? 'blank',
      status: 'draft', lifespan: null, expiresAt: null, publishedAt: null, version: 1, createdAt: now, updatedAt: now,
    };
    await store.createPublication(p);
    res.status(201).json({ publication: serializePub(p, []) });
  }));

  router.get('/publications/:id', requireAuth, wrap(async (req, res) => {
    const p = await ownPublication(req, res); if (!p) return;
    const blocks = await resolveBlocks(await store.getBlocks(p.id), 'owner');
    res.json({ publication: serializePub(p, blocks) });
  }));

  router.put('/publications/:id', requireAuth, wrap(async (req, res) => {
    const p = await ownPublication(req, res); if (!p) return;
    if (p.status === 'revoked') return err(res, 410, 'revoked');
    const parsed = z.object({
      title: z.string().max(300).default(''),
      description: z.string().max(2000).nullable().optional(),
      // Optional: omitting templateId preserves the stored value (older clients must not reset it).
      templateId: z.enum(TEMPLATE_IDS).optional(),
      blocks: z.array(z.any()).max(200),
      version: z.number().int().min(1),
    }).safeParse(req.body);
    if (!parsed.success) return err(res, 400, 'Invalid publication data');
    const sanitized = sanitizeBlocks(parsed.data.blocks);
    if (!sanitized.ok) return err(res, 400, sanitized.error);
    // Referenced assets must belong to owner, be stored, and match expected category.
    const refs = referencedAssets(sanitized.blocks);
    if (refs.all.size) {
      const assets = new Map((await store.getMediaByIds([...refs.all])).map((a) => [a.id, a]));
      for (const [assetId, category] of refs.originals) {
        const a = assets.get(assetId);
        if (!a || a.ownerId !== uid(req) || a.status !== 'stored' || a.category !== category) return err(res, 400, 'Invalid media reference');
      }
      for (const assetId of refs.images) {
        const a = assets.get(assetId);
        if (!a || a.ownerId !== uid(req) || a.status !== 'stored' || a.category !== 'image') return err(res, 400, 'Invalid media reference');
      }
    }
    const result = await store.replacePublication(uid(req), p.id, {
      title: parsed.data.title, description: parsed.data.description ?? null, templateId: parsed.data.templateId,
      blocks: sanitized.blocks, version: parsed.data.version,
    });
    if (result.kind === 'conflict') return err(res, 409, 'This publication was changed elsewhere', { currentVersion: result.currentVersion });
    if (result.kind === 'gone') return err(res, 410, 'revoked');
    if (result.kind === 'not_found') return err(res, 404, 'Not found');
    const blocks = await resolveBlocks(sanitized.blocks, 'owner');
    res.json({ publication: serializePub(result.publication, blocks) });
  }));

  router.post('/publications/:id/publish', requireAuth, wrap(async (req, res) => {
    const p = await ownPublication(req, res); if (!p) return;
    const parsed = z.object({ lifespan: z.enum(['1h', '24h', '3d', '7d', '30d', 'permanent']) }).safeParse(req.body);
    if (!parsed.success) return err(res, 400, 'Invalid lifespan');
    const blocks = await store.getBlocks(p.id);
    if (!blocks.some(blockHasContent)) return err(res, 400, 'Add some content before publishing');
    const now = new Date();
    const updated = await store.updatePublication(p.id, {
      status: 'published', lifespan: parsed.data.lifespan as Lifespan,
      publicId: p.publicId || generatePublicId(),
      expiresAt: computeExpiry(parsed.data.lifespan as Lifespan, now),
      publishedAt: now.toISOString(),
    });
    res.json({ publication: serializePub(updated!, await resolveBlocks(blocks, 'owner')) });
  }));

  router.post('/publications/:id/revoke', requireAuth, wrap(async (req, res) => {
    const p = await ownPublication(req, res); if (!p) return;
    if (p.status === 'draft') return err(res, 400, 'Publication is not published');
    const updated = p.status === 'revoked' ? p : await store.updatePublication(p.id, { status: 'revoked' });
    res.json({ publication: serializePub(updated!, await resolveBlocks(await store.getBlocks(p.id), 'owner')) });
  }));

  router.delete('/publications/:id', requireAuth, wrap(async (req, res) => {
    const p = await ownPublication(req, res); if (!p) return;
    const blocks = await store.getBlocks(p.id);
    const refs = referencedAssets(blocks);
    // Only delete assets not referenced by owner's other publications.
    const otherRefs = referencedAssets(await store.getOtherBlocks(uid(req), p.id));
    const toDeleteIds = [...refs.all].filter((id) => !otherRefs.all.has(id));
    const assets = await store.getMediaByIds(toDeleteIds);
    const owned = assets.filter((a) => a.ownerId === uid(req));
    if (storage.configured && owned.length) {
      try { await storage.deleteObjects(owned.map((a) => a.storageKey)); } catch { /* orphan cleanup best-effort */ }
    }
    await store.deletePublication(p.id, owned.map((a) => a.id));
    res.json({ ok: true });
  }));

  // ---------- Media ----------
  router.post('/media/presign', requireAuth, wrap(async (req, res) => {
    const parsed = z.object({
      filename: z.string().min(1).max(255), mimeType: z.string().min(1).max(100),
      size: z.number().int().positive(), category: z.string(), kind: z.string(),
    }).safeParse(req.body);
    if (!parsed.success) return err(res, 400, 'Invalid upload request');
    const v = validateUpload(parsed.data);
    if (!v.ok) return err(res, 400, v.error);
    if (!storage.configured) return err(res, 503, 'Storage is not configured');
    const assetId = crypto.randomUUID();
    const filename = sanitizeFilename(parsed.data.filename);
    const storageKey = `users/${uid(req)}/${assetId}/${filename}`;
    const asset: MediaAsset = {
      id: assetId, ownerId: uid(req), storageKey, originalFilename: filename,
      mimeType: v.mimeType, size: parsed.data.size, category: v.category, kind: v.kind,
      status: 'pending', createdAt: new Date().toISOString(),
    };
    await store.createMedia(asset);
    const expiresIn = 900;
    const uploadUrl = await storage.presignPut(storageKey, v.mimeType, parsed.data.size, expiresIn);
    res.json({ assetId, uploadUrl, storageKey, expiresIn });
  }));

  const serializeAsset = (a: MediaAsset) => ({
    id: a.id, filename: a.originalFilename, mimeType: a.mimeType, size: a.size,
    category: a.category, kind: a.kind, status: a.status,
  });

  router.post('/media/:assetId/confirm', requireAuth, wrap(async (req, res) => {
    const a = await store.getMedia(req.params.assetId);
    if (!a || a.ownerId !== uid(req)) return err(res, 404, 'Not found');
    if (a.status === 'stored') return res.json({ asset: serializeAsset(a) });
    const head = storage.configured ? await storage.head(a.storageKey) : null;
    const headType = head?.contentType?.toLowerCase().split(';')[0].trim();
    const familyOk = !headType || headType === a.mimeType || headType.split('/')[0] === a.mimeType.split('/')[0];
    if (!head || head.size !== a.size || !familyOk) {
      await store.setMediaStatus(a.id, 'failed');
      return err(res, 400, 'Upload could not be verified');
    }
    await store.setMediaStatus(a.id, 'stored');
    res.json({ asset: serializeAsset({ ...a, status: 'stored' }) });
  }));

  const mediaRedirect = (disposition: 'inline' | 'attachment') => wrap(async (req, res) => {
    const a = await store.getMedia(req.params.assetId);
    if (!a || a.ownerId !== uid(req) || a.status !== 'stored') return err(res, 404, 'Not found');
    if (!storage.configured) return err(res, 503, 'Storage is not configured');
    const url = await storage.presignGet(a.storageKey, {
      disposition, filename: a.originalFilename, contentType: a.mimeType, expiresIn: 3600,
    });
    res.redirect(302, url);
  });
  router.get('/media/:assetId/view', requireAuth, mediaRedirect('inline'));
  router.get('/media/:assetId/download', requireAuth, mediaRedirect('attachment'));

  // ---------- ZIP ----------
  async function sendZip(res: Response, pub: Publication, blockId: string) {
    const blocks = await store.getBlocks(pub.id);
    const block = blocks.find((b) => b.id === blockId);
    if (!block || block.type !== 'image') return err(res, 404, 'Not found');
    const images = block.content.images || [];
    if (!images.length) return err(res, 400, 'Gallery is empty');
    if (!storage.configured) return err(res, 503, 'Storage is not configured');
    const assets = new Map((await store.getMediaByIds(images.map((i: any) => i.assetId))).map((a) => [a.id, a]));
    const items = images.map((i: any) => assets.get(i.assetId)).filter((a: any) => a && a.status === 'stored' && a.ownerId === pub.ownerId);
    if (!items.length) return err(res, 404, 'Not found');
    const names = dedupeFilenames(items.map((a: MediaAsset) => sanitizeFilename(a.originalFilename)));
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${slugify(pub.title)}-gallery.zip"`);
    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', () => { try { res.destroy(); } catch { /* noop */ } });
    archive.pipe(res);
    for (let i = 0; i < items.length; i++) {
      const stream = await storage.getStream(items[i].storageKey);
      archive.append(stream, { name: names[i] });
    }
    await archive.finalize();
  }
  router.get('/publications/:id/blocks/:blockId/zip', requireAuth, wrap(async (req, res) => {
    const p = await ownPublication(req, res); if (!p) return;
    await sendZip(res, p, req.params.blockId);
  }));

  // ---------- Public ----------
  router.get('/public/:publicId', wrap(async (req, res) => {
    const p = await livePublication(res, req.params.publicId); if (!p) return;
    const blocks = await resolveBlocks(await store.getBlocks(p.id), 'public', p.publicId!);
    res.json({
      publication: {
        title: p.title, description: p.description, templateId: p.templateId ?? 'blank', publishedAt: p.publishedAt,
        expiresAt: p.expiresAt, publicId: p.publicId,
      },
      blocks,
    });
  }));

  router.get('/public/:publicId/media/:assetId/download', wrap(async (req, res) => {
    const p = await livePublication(res, req.params.publicId); if (!p) return;
    const refs = referencedAssets(await store.getBlocks(p.id));
    if (!refs.originals.has(req.params.assetId)) return err(res, 404, 'Not found');
    const a = await store.getMedia(req.params.assetId);
    if (!a || a.ownerId !== p.ownerId || a.status !== 'stored') return err(res, 404, 'Not found');
    if (!storage.configured) return err(res, 503, 'Storage is not configured');
    const url = await storage.presignGet(a.storageKey, {
      disposition: 'attachment', filename: a.originalFilename, contentType: a.mimeType, expiresIn: 3600,
    });
    res.redirect(302, url);
  }));

  router.get('/public/:publicId/blocks/:blockId/zip', wrap(async (req, res) => {
    const p = await livePublication(res, req.params.publicId); if (!p) return;
    await sendZip(res, p, req.params.blockId);
  }));

  router.use((_req, res) => err(res, 404, 'Not found'));

  // Mount at both /api and / (Vercel rewrite may preserve or strip the prefix).
  app.use('/api', router);
  app.use('/', router);

  app.use((e: any, _req: Request, res: Response, _next: NextFunction) => {
    if (e?.type === 'entity.too.large') return err(res, 413, 'Request too large');
    if (e instanceof SyntaxError) return err(res, 400, 'Invalid JSON');
    console.error('api error', e?.message || e);
    if (!res.headersSent) err(res, 500, 'Something went wrong');
  });
  return app;
}
