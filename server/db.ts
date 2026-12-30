import pg from 'pg';
import type { Store, User, Publication, MediaAsset, PasswordReset, ReplaceResult } from './store.js';
import type { Block, TemplateId } from './logic.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY, email TEXT NOT NULL, name TEXT, password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));
CREATE TABLE IF NOT EXISTS publications (
  id UUID PRIMARY KEY, owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_id TEXT UNIQUE, title TEXT NOT NULL DEFAULT '', description TEXT,
  status TEXT NOT NULL DEFAULT 'draft', lifespan TEXT, expires_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ, template_id TEXT NOT NULL DEFAULT 'blank', version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE publications ADD COLUMN IF NOT EXISTS template_id TEXT NOT NULL DEFAULT 'blank';
CREATE INDEX IF NOT EXISTS publications_owner_idx ON publications(owner_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS blocks (
  id TEXT NOT NULL, publication_id UUID NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  type TEXT NOT NULL, position INT NOT NULL, content JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (publication_id, id));
CREATE INDEX IF NOT EXISTS blocks_pub_idx ON blocks(publication_id, position);
CREATE TABLE IF NOT EXISTS media_assets (
  id UUID PRIMARY KEY, owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  storage_key TEXT NOT NULL UNIQUE, original_filename TEXT NOT NULL, mime_type TEXT NOT NULL,
  size BIGINT NOT NULL, category TEXT NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS media_owner_idx ON media_assets(owner_id);
CREATE TABLE IF NOT EXISTS password_resets (
  id UUID PRIMARY KEY, user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
`;

const iso = (v: any): string | null => (v ? new Date(v).toISOString() : null);
const mapUser = (r: any): User => ({ id: r.id, email: r.email, name: r.name, passwordHash: r.password_hash, createdAt: iso(r.created_at)! });
const mapPub = (r: any): Publication => ({
  id: r.id, ownerId: r.owner_id, publicId: r.public_id, title: r.title, description: r.description, templateId: (r.template_id ?? 'blank') as TemplateId,
  status: r.status, lifespan: r.lifespan, expiresAt: iso(r.expires_at), publishedAt: iso(r.published_at),
  version: r.version, createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
});
const mapMedia = (r: any): MediaAsset => ({
  id: r.id, ownerId: r.owner_id, storageKey: r.storage_key, originalFilename: r.original_filename,
  mimeType: r.mime_type, size: Number(r.size), category: r.category, kind: r.kind, status: r.status,
  createdAt: iso(r.created_at)!,
});
const mapBlock = (r: any): Block => ({ id: r.id, type: r.type, position: r.position, content: r.content });

export class PgStore implements Store {
  pool: pg.Pool;
  private schemaReady: Promise<void> | null = null;
  constructor(connectionString: string) {
    const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
    this.pool = new pg.Pool({
      connectionString, max: 5,
      ssl: isLocal ? undefined : { rejectUnauthorized: false },
    });
  }
  ensureSchema(): Promise<void> {
    if (!this.schemaReady) {
      this.schemaReady = this.pool.query(SCHEMA).then(() => undefined).catch((e) => { this.schemaReady = null; throw e; });
    }
    return this.schemaReady;
  }
  private async q(text: string, params: any[] = []) { await this.ensureSchema(); return this.pool.query(text, params); }

  async health() { try { await this.q('SELECT 1'); return true; } catch { return false; } }
  async createUser(u: User) {
    await this.q('INSERT INTO users(id,email,name,password_hash,created_at) VALUES($1,$2,$3,$4,$5)',
      [u.id, u.email, u.name, u.passwordHash, u.createdAt]);
  }
  async getUserByEmail(email: string) {
    const r = await this.q('SELECT * FROM users WHERE lower(email)=lower($1)', [email]);
    return r.rows[0] ? mapUser(r.rows[0]) : null;
  }
  async getUserById(id: string) {
    const r = await this.q('SELECT * FROM users WHERE id=$1', [id]);
    return r.rows[0] ? mapUser(r.rows[0]) : null;
  }
  async createPublication(p: Publication) {
    await this.q(`INSERT INTO publications(id,owner_id,public_id,title,description,status,lifespan,expires_at,published_at,template_id,version,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [p.id, p.ownerId, p.publicId, p.title, p.description, p.status, p.lifespan, p.expiresAt, p.publishedAt, p.templateId ?? 'blank', p.version, p.createdAt, p.updatedAt]);
  }
  async listPublications(ownerId: string) {
    const r = await this.q("SELECT * FROM publications WHERE owner_id=$1 AND status<>'deleted' ORDER BY updated_at DESC", [ownerId]);
    return r.rows.map(mapPub);
  }
  async getPublication(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const r = await this.q('SELECT * FROM publications WHERE id=$1', [id]);
    return r.rows[0] ? mapPub(r.rows[0]) : null;
  }
  async getPublicationByPublicId(publicId: string) {
    const r = await this.q('SELECT * FROM publications WHERE public_id=$1', [publicId]);
    return r.rows[0] ? mapPub(r.rows[0]) : null;
  }
  async getBlocks(publicationId: string) {
    const r = await this.q('SELECT * FROM blocks WHERE publication_id=$1 ORDER BY position ASC', [publicationId]);
    return r.rows.map(mapBlock);
  }
  async getOtherBlocks(ownerId: string, excludeId: string) {
    const r = await this.q(`SELECT b.* FROM blocks b JOIN publications p ON p.id=b.publication_id
      WHERE p.owner_id=$1 AND p.id<>$2 AND p.status<>'deleted'`, [ownerId, excludeId]);
    return r.rows.map(mapBlock);
  }
  async replacePublication(ownerId: string, id: string, data: { title: string; description: string | null; templateId?: TemplateId | null; blocks: Block[]; version: number }): Promise<ReplaceResult> {
    await this.ensureSchema();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query('SELECT * FROM publications WHERE id=$1 FOR UPDATE', [id]);
      const row = r.rows[0];
      if (!row || row.owner_id !== ownerId || row.status === 'deleted') { await client.query('ROLLBACK'); return { kind: 'not_found' }; }
      if (row.status === 'revoked') { await client.query('ROLLBACK'); return { kind: 'gone' }; }
      if (row.version !== data.version) { await client.query('ROLLBACK'); return { kind: 'conflict', currentVersion: row.version }; }
      const upd = await client.query(
        'UPDATE publications SET title=$1, description=$2, template_id=COALESCE($3, template_id), version=version+1, updated_at=now() WHERE id=$4 RETURNING *',
        [data.title, data.description, data.templateId ?? null, id]);
      await client.query('DELETE FROM blocks WHERE publication_id=$1', [id]);
      for (const b of data.blocks) {
        await client.query('INSERT INTO blocks(id,publication_id,type,position,content) VALUES($1,$2,$3,$4,$5)',
          [b.id, id, b.type, b.position, JSON.stringify(b.content)]);
      }
      await client.query('COMMIT');
      return { kind: 'ok', publication: mapPub(upd.rows[0]) };
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  }
  async updatePublication(id: string, fields: any) {
    const cols: Record<string, string> = { status: 'status', publicId: 'public_id', lifespan: 'lifespan', expiresAt: 'expires_at', publishedAt: 'published_at' };
    const sets: string[] = []; const vals: any[] = [];
    for (const [k, col] of Object.entries(cols)) if (k in fields) { vals.push(fields[k]); sets.push(`${col}=$${vals.length}`); }
    if (!sets.length) return this.getPublication(id);
    vals.push(id);
    const r = await this.q(`UPDATE publications SET ${sets.join(',')}, updated_at=now() WHERE id=$${vals.length} RETURNING *`, vals);
    return r.rows[0] ? mapPub(r.rows[0]) : null;
  }
  async deletePublication(id: string, mediaIdsToDelete: string[]) {
    await this.ensureSchema();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (mediaIdsToDelete.length) await client.query('DELETE FROM media_assets WHERE id = ANY($1::uuid[])', [mediaIdsToDelete]);
      await client.query('DELETE FROM publications WHERE id=$1', [id]); // blocks cascade
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  }
  async createMedia(m: MediaAsset) {
    await this.q(`INSERT INTO media_assets(id,owner_id,storage_key,original_filename,mime_type,size,category,kind,status,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [m.id, m.ownerId, m.storageKey, m.originalFilename, m.mimeType, m.size, m.category, m.kind, m.status, m.createdAt]);
  }
  async getMedia(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const r = await this.q('SELECT * FROM media_assets WHERE id=$1', [id]);
    return r.rows[0] ? mapMedia(r.rows[0]) : null;
  }
  async getMediaByIds(ids: string[]) {
    const valid = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i));
    if (!valid.length) return [];
    const r = await this.q('SELECT * FROM media_assets WHERE id = ANY($1::uuid[])', [valid]);
    return r.rows.map(mapMedia);
  }
  async setMediaStatus(id: string, status: MediaAsset['status']) {
    await this.q('UPDATE media_assets SET status=$1 WHERE id=$2', [status, id]);
  }
  async createPasswordReset(r: PasswordReset) {
    await this.q('INSERT INTO password_resets(id,user_id,token_hash,expires_at,used_at) VALUES($1,$2,$3,$4,$5)',
      [r.id, r.userId, r.tokenHash, r.expiresAt, r.usedAt]);
  }
  async consumePasswordReset(tokenHash: string, newPasswordHash: string, now: Date) {
    await this.ensureSchema();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(
        'UPDATE password_resets SET used_at=$1 WHERE token_hash=$2 AND used_at IS NULL AND expires_at>$1 RETURNING user_id',
        [now.toISOString(), tokenHash]);
      if (!r.rows[0]) { await client.query('ROLLBACK'); return false; }
      await client.query('UPDATE users SET password_hash=$1 WHERE id=$2', [newPasswordHash, r.rows[0].user_id]);
      await client.query('UPDATE password_resets SET used_at=$1 WHERE user_id=$2 AND used_at IS NULL', [now.toISOString(), r.rows[0].user_id]);
      await client.query('COMMIT');
      return true;
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  }
}
