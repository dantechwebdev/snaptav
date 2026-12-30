import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { Readable } from 'node:stream';
import { createApp } from '../server/app.js';
import { MemoryStore } from '../server/store.js';
import type { Storage } from '../server/storage.js';
import { sanitizeBlocks, validateUpload, computeExpiry, generatePublicId } from '../server/logic.js';

class FakeStorage implements Storage {
  configured = true;
  objects = new Map<string, { body: Buffer; contentType: string }>();
  async presignPut(key: string) { return `https://storage.test/put/${encodeURIComponent(key)}`; }
  async presignGet(key: string, opts: any) { return `https://storage.test/get/${encodeURIComponent(key)}?d=${opts.disposition}`; }
  async head(key: string) { const o = this.objects.get(key); return o ? { size: o.body.length, contentType: o.contentType } : null; }
  async getStream(key: string) { const o = this.objects.get(key); if (!o) throw new Error('missing'); return Readable.from(o.body); }
  async deleteObjects(keys: string[]) { for (const k of keys) this.objects.delete(k); }
}

let store: MemoryStore; let storage: FakeStorage; let app: any; let resetTokens: string[];
beforeEach(() => {
  store = new MemoryStore(); storage = new FakeStorage(); resetTokens = [];
  app = createApp({
    store, storage, secret: 'test-secret', appUrl: 'https://app.test',
    mailer: { async sendReset(_e, token) { resetTokens.push(token); } },
    fetchIndexHtml: async () => '<!doctype html><html><head><title>Old</title></head><body><div id="root"></div></body></html>',
  });
});

async function register(email = 'a@test.com') {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/register').send({ email, password: 'password123', name: 'A' });
  expect(r.status).toBe(201);
  return { agent, user: r.body.user };
}
async function uploadImage(agent: any, filename = 'photo.jpg', body = Buffer.from('jpeg-bytes')) {
  const pre = await agent.post('/api/media/presign').send({ filename, mimeType: 'image/jpeg', size: body.length, category: 'image', kind: 'original' });
  expect(pre.status).toBe(200);
  storage.objects.set(pre.body.storageKey, { body, contentType: 'image/jpeg' });
  const conf = await agent.post(`/api/media/${pre.body.assetId}/confirm`).send({});
  expect(conf.status).toBe(200); expect(conf.body.asset.status).toBe('stored');
  return pre.body.assetId as string;
}
async function makePub(agent: any, blocks: any[]) {
  const c = await agent.post('/api/publications').send({ title: 'Hello <World>' });
  expect(c.status).toBe(201);
  const pub = c.body.publication;
  const put = await agent.put(`/api/publications/${pub.id}`).send({ title: 'Hello <World>', description: 'Desc & more', blocks, version: pub.version });
  expect(put.status).toBe(200);
  return put.body.publication;
}
const textBlock = (id: string, text: string) => ({ id, type: 'text', position: 0, content: { nodes: [{ kind: 'paragraph', spans: [{ text }] }] } });

describe('auth', () => {
  it('register/login/me/logout, dup 409, bad login 401', async () => {
    const { agent, user } = await register();
    expect(user.email).toBe('a@test.com');
    expect((await agent.get('/api/auth/me')).body.user.id).toBe(user.id);
    expect((await request(app).post('/api/auth/register').send({ email: 'A@test.com', password: 'password123' })).status).toBe(409);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@test.com', password: 'wrong-pass' })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: 'nobody@test.com', password: 'password123' })).status).toBe(401);
    const login = request.agent(app);
    expect((await login.post('/api/auth/login').send({ email: 'a@test.com', password: 'password123' })).status).toBe(200);
    await login.post('/api/auth/logout').send({});
    expect((await login.get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });
  it('forgot is enumeration-safe; reset is single-use', async () => {
    await register();
    expect((await request(app).post('/api/auth/forgot').send({ email: 'ghost@test.com' })).body).toEqual({ ok: true });
    expect(resetTokens).toHaveLength(0);
    expect((await request(app).post('/api/auth/forgot').send({ email: 'a@test.com' })).body).toEqual({ ok: true });
    expect(resetTokens).toHaveLength(1);
    expect((await request(app).post('/api/auth/reset').send({ token: resetTokens[0], password: 'newpassword1' })).status).toBe(200);
    expect((await request(app).post('/api/auth/reset').send({ token: resetTokens[0], password: 'anotherpass1' })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: 'a@test.com', password: 'newpassword1' })).status).toBe(200);
  });
});

describe('publications', () => {
  it('draft CRUD, ordering, version conflict 409', async () => {
    const { agent } = await register();
    const pub = await makePub(agent, [textBlock('b2', 'second-in-array-first'), textBlock('b1', 'other')]);
    expect(pub.version).toBe(2);
    expect(pub.blocks.map((b: any) => b.id)).toEqual(['b2', 'b1']);
    expect(pub.blocks.map((b: any) => b.position)).toEqual([0, 1]);
    const conflict = await agent.put(`/api/publications/${pub.id}`).send({ title: 'x', blocks: [], version: 1 });
    expect(conflict.status).toBe(409); expect(conflict.body.currentVersion).toBe(2);
    const list = await agent.get('/api/publications');
    expect(list.body.publications).toHaveLength(1);
    expect(list.body.publications[0].status).toBe('draft');
  });
  it('publish + public fetch with resolved urls; empty publish 400', async () => {
    const { agent } = await register();
    const assetId = await uploadImage(agent);
    const empty = await makePub(agent, []);
    expect((await agent.post(`/api/publications/${empty.id}/publish`).send({ lifespan: '7d' })).status).toBe(400);
    const pub = await makePub(agent, [
      textBlock('t1', 'hi'),
      { id: 'i1', type: 'image', position: 1, content: { layout: 'grid', images: [{ assetId, caption: 'cap' }] } },
    ]);
    const published = await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: '7d' });
    expect(published.status).toBe(200);
    const { publicId, expiresAt } = published.body.publication;
    expect(publicId.length).toBeGreaterThanOrEqual(16);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
    const pubRes = await request(app).get(`/api/public/${publicId}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.publication.title).toBe('Hello <World>');
    const img = pubRes.body.blocks[1].content.images[0];
    expect(img.viewUrl).toContain('storage.test/get');
    expect(img.downloadUrl).toBe(`/api/public/${publicId}/media/${assetId}/download`);
    const dl = await request(app).get(img.downloadUrl);
    expect(dl.status).toBe(302); expect(dl.headers.location).toContain('attachment');
    // republish keeps publicId
    const again = await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: 'permanent' });
    expect(again.body.publication.publicId).toBe(publicId);
    expect(again.body.publication.expiresAt).toBeNull();
  });
  it('expiry refusal incl download; revoke refusal incl zip; delete removes', async () => {
    const { agent } = await register();
    const assetId = await uploadImage(agent);
    const pub = await makePub(agent, [{ id: 'i1', type: 'image', position: 0, content: { layout: 'grid', images: [{ assetId }] } }]);
    const published = (await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: '1h' })).body.publication;
    // backdate expiry
    store.publications.get(pub.id)!.expiresAt = new Date(Date.now() - 1000).toISOString();
    expect((await request(app).get(`/api/public/${published.publicId}`)).status).toBe(410);
    expect((await request(app).get(`/api/public/${published.publicId}`)).body.error).toBe('expired');
    expect((await request(app).get(`/api/public/${published.publicId}/media/${assetId}/download`)).status).toBe(410);
    expect((await request(app).get(`/api/public/${published.publicId}/blocks/i1/zip`)).status).toBe(410);
    // republish then revoke
    await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: '7d' });
    expect((await request(app).get(`/api/public/${published.publicId}`)).status).toBe(200);
    await agent.post(`/api/publications/${pub.id}/revoke`).send({});
    const revoked = await request(app).get(`/api/public/${published.publicId}`);
    expect(revoked.status).toBe(410); expect(revoked.body.error).toBe('revoked');
    expect((await request(app).get(`/api/public/${published.publicId}/media/${assetId}/download`)).status).toBe(410);
    expect((await request(app).get(`/api/public/${published.publicId}/blocks/i1/zip`)).status).toBe(410);
    // delete removes publication, media row and object
    expect(storage.objects.size).toBe(1);
    expect((await agent.delete(`/api/publications/${pub.id}`)).body).toEqual({ ok: true });
    expect((await agent.get(`/api/publications/${pub.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/public/${published.publicId}`)).status).toBe(404);
    expect(store.media.size).toBe(0); expect(storage.objects.size).toBe(0);
  });
  it('ZIP contains originals with deduped names', async () => {
    const { agent } = await register();
    const a1 = await uploadImage(agent, 'same.jpg', Buffer.from('one'));
    const a2 = await uploadImage(agent, 'same.jpg', Buffer.from('two'));
    const pub = await makePub(agent, [{ id: 'gal', type: 'image', position: 0, content: { layout: 'grid', images: [{ assetId: a1 }, { assetId: a2 }] } }]);
    const published = (await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: 'permanent' })).body.publication;
    const zip = await request(app).get(`/api/public/${published.publicId}/blocks/gal/zip`).buffer(true)
      .parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(zip.status).toBe(200);
    expect(zip.headers['content-disposition']).toContain('hello-world-gallery.zip');
    const buf: Buffer = zip.body;
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    expect(buf.includes(Buffer.from('same.jpg'))).toBe(true);
    expect(buf.includes(Buffer.from('same-2.jpg'))).toBe(true);
    // owner variant too
    expect((await agent.get(`/api/publications/${pub.id}/blocks/gal/zip`)).status).toBe(200);
  });
});

describe('IDOR', () => {
  it("user B cannot access A's publication or media", async () => {
    const a = await register('a@test.com');
    const b = await register('b@test.com');
    const assetId = await uploadImage(a.agent);
    const pub = await makePub(a.agent, [textBlock('t', 'secret')]);
    expect((await b.agent.get(`/api/publications/${pub.id}`)).status).toBe(404);
    expect((await b.agent.put(`/api/publications/${pub.id}`).send({ title: 'x', blocks: [], version: pub.version })).status).toBe(404);
    expect((await b.agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: '7d' })).status).toBe(404);
    expect((await b.agent.post(`/api/publications/${pub.id}/revoke`).send({})).status).toBe(404);
    expect((await b.agent.delete(`/api/publications/${pub.id}`)).status).toBe(404);
    expect((await b.agent.post(`/api/media/${assetId}/confirm`).send({})).status).toBe(404);
    expect((await b.agent.get(`/api/media/${assetId}/view`)).status).toBe(404);
    expect((await b.agent.get(`/api/media/${assetId}/download`)).status).toBe(404);
    expect((await b.agent.get('/api/publications')).body.publications).toHaveLength(0);
    // B cannot reference A's asset in B's publication
    const bPub = await b.agent.post('/api/publications').send({});
    const ref = await b.agent.put(`/api/publications/${bPub.body.publication.id}`).send({
      title: '', version: 1,
      blocks: [{ id: 'i', type: 'image', position: 0, content: { layout: 'grid', images: [{ assetId }] } }],
    });
    expect(ref.status).toBe(400);
  });
});

describe('media presign validation', () => {
  it('rejects bad mime, oversize, executables, derivative abuse', async () => {
    const { agent } = await register();
    const bad = (body: any) => agent.post('/api/media/presign').send(body);
    expect((await bad({ filename: 'x.exe', mimeType: 'application/octet-stream', size: 10, category: 'image', kind: 'original' })).status).toBe(400);
    expect((await bad({ filename: 'x.jpg', mimeType: 'image/jpeg', size: 21 * 1024 * 1024, category: 'image', kind: 'original' })).status).toBe(400);
    expect((await bad({ filename: 'x.mp4', mimeType: 'video/mp4', size: 201 * 1024 * 1024, category: 'video', kind: 'original' })).status).toBe(400);
    expect((await bad({ filename: 'x.svg', mimeType: 'image/svg+xml', size: 10, category: 'image', kind: 'original' })).status).toBe(400);
    expect((await bad({ filename: 'x.mp3', mimeType: 'audio/mpeg', size: 10, category: 'audio', kind: 'derivative' })).status).toBe(400);
    expect((await bad({ filename: 'x.jpg', mimeType: 'image/jpeg', size: 6 * 1024 * 1024, category: 'image', kind: 'thumbnail' })).status).toBe(400);
    expect((await request(app).post('/api/media/presign').send({ filename: 'x.jpg', mimeType: 'image/jpeg', size: 10, category: 'image', kind: 'original' })).status).toBe(401);
  });
  it('confirm rejects size mismatch and marks failed', async () => {
    const { agent } = await register();
    const pre = await agent.post('/api/media/presign').send({ filename: 'x.jpg', mimeType: 'image/jpeg', size: 100, category: 'image', kind: 'original' });
    storage.objects.set(pre.body.storageKey, { body: Buffer.from('short'), contentType: 'image/jpeg' });
    expect((await agent.post(`/api/media/${pre.body.assetId}/confirm`).send({})).status).toBe(400);
    expect(store.media.get(pre.body.assetId)!.status).toBe('failed');
  });
});

describe('sanitisation & pure logic', () => {
  it('strips javascript: hrefs, unknown nodes/fields', async () => {
    const { agent } = await register();
    const pub = await makePub(agent, [{
      id: 't', type: 'text', position: 0, evil: true,
      content: { nodes: [
        { kind: 'paragraph', onclick: 'x', spans: [{ text: 'click', href: 'javascript:alert(1)', style: 'x' }, { text: 'ok', href: 'https://example.com', bold: true }] },
        { kind: 'script', spans: [{ text: 'nope' }] },
        { kind: 'list', ordered: true, items: [[{ text: 'one' }]] },
      ], extra: 1 },
    }]);
    const nodes = pub.blocks[0].content.nodes;
    expect(nodes).toHaveLength(2);
    expect(nodes[0].spans[0].href).toBeUndefined();
    expect(nodes[0].spans[1].href).toBe('https://example.com');
    expect(nodes[0].onclick).toBeUndefined();
    expect(pub.blocks[0].evil).toBeUndefined();
    expect(sanitizeBlocks([{ id: 'x', type: 'embed', content: {} }]).ok).toBe(false);
  });
  it('lifespan, publicId, upload validation units', () => {
    const from = new Date('2026-01-01T00:00:00Z');
    expect(computeExpiry('1h', from)).toBe('2026-01-01T01:00:00.000Z');
    expect(computeExpiry('permanent', from)).toBeNull();
    expect(generatePublicId()).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(validateUpload({ filename: 'a.heic', mimeType: 'image/heic', size: 10, category: 'image', kind: 'original' }).ok).toBe(true);
    expect(validateUpload({ filename: 'a.jpg', mimeType: 'video/mp4', size: 10, category: 'image', kind: 'original' }).ok).toBe(false);
  });
});

describe('OG & health', () => {
  it('health and OG injection with escaping; generic for missing', async () => {
    const { agent } = await register();
    expect((await request(app).get('/api/health')).body).toEqual({ ok: true, db: true, storageConfigured: true });
    const assetId = await uploadImage(agent);
    const pub = await makePub(agent, [{ id: 'i', type: 'image', position: 0, content: { layout: 'grid', images: [{ assetId }] } }]);
    const published = (await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: '7d' })).body.publication;
    const og = await request(app).get(`/api/index?__og=${published.publicId}`);
    expect(og.status).toBe(200);
    expect(og.text).toContain('Hello &lt;World&gt;');
    expect(og.text).toContain('og:image');
    expect(og.text).not.toContain('<title>Hello <World></title>');
    const generic = await request(app).get('/api/index?__og=doesnotexist123456');
    expect(generic.status).toBe(200); expect(generic.text).toContain('<title>SnaPTAV</title>');
  });
});
