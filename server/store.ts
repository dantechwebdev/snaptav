import type { Block, Category, Lifespan, MediaKind, PubStatus, TemplateId } from './logic.js';

export interface User { id: string; email: string; name: string | null; passwordHash: string; createdAt: string }
export interface Publication {
  id: string; ownerId: string; publicId: string | null; title: string; description: string | null;
  templateId?: TemplateId | null;
  status: PubStatus; lifespan: Lifespan | null; expiresAt: string | null; publishedAt: string | null;
  version: number; createdAt: string; updatedAt: string;
}
export interface MediaAsset {
  id: string; ownerId: string; storageKey: string; originalFilename: string; mimeType: string;
  size: number; category: Category; kind: MediaKind; status: 'pending' | 'stored' | 'failed'; createdAt: string;
}
export interface PasswordReset { id: string; userId: string; tokenHash: string; expiresAt: string; usedAt: string | null }

export type ReplaceResult =
  | { kind: 'ok'; publication: Publication }
  | { kind: 'conflict'; currentVersion: number }
  | { kind: 'not_found' } | { kind: 'gone' };

export interface Store {
  health(): Promise<boolean>;
  createUser(u: User): Promise<void>;
  getUserByEmail(email: string): Promise<User | null>;
  getUserById(id: string): Promise<User | null>;
  createPublication(p: Publication): Promise<void>;
  listPublications(ownerId: string): Promise<Publication[]>;
  getPublication(id: string): Promise<Publication | null>;
  getPublicationByPublicId(publicId: string): Promise<Publication | null>;
  getBlocks(publicationId: string): Promise<Block[]>;
  /** All blocks of owner's other (non-deleted) publications — for shared-asset checks on delete. */
  getOtherBlocks(ownerId: string, excludePublicationId: string): Promise<Block[]>;
  replacePublication(ownerId: string, id: string, data: { title: string; description: string | null; templateId?: TemplateId | null; blocks: Block[]; version: number }): Promise<ReplaceResult>;
  updatePublication(id: string, fields: Partial<Pick<Publication, 'status' | 'publicId' | 'lifespan' | 'expiresAt' | 'publishedAt'>>): Promise<Publication | null>;
  deletePublication(id: string, mediaIdsToDelete: string[]): Promise<void>;
  createMedia(m: MediaAsset): Promise<void>;
  getMedia(id: string): Promise<MediaAsset | null>;
  getMediaByIds(ids: string[]): Promise<MediaAsset[]>;
  setMediaStatus(id: string, status: MediaAsset['status']): Promise<void>;
  createPasswordReset(r: PasswordReset): Promise<void>;
  /** Atomically consume a valid reset token and set the new password. */
  consumePasswordReset(tokenHash: string, newPasswordHash: string, now: Date): Promise<boolean>;
}

export class MemoryStore implements Store {
  users = new Map<string, User>();
  publications = new Map<string, Publication>();
  blocks = new Map<string, Block[]>(); // publicationId -> blocks
  media = new Map<string, MediaAsset>();
  resets = new Map<string, PasswordReset>(); // tokenHash -> reset

  async health() { return true; }
  async createUser(u: User) {
    if ([...this.users.values()].some((x) => x.email === u.email)) throw Object.assign(new Error('dup'), { code: '23505' });
    this.users.set(u.id, { ...u });
  }
  async getUserByEmail(email: string) { return [...this.users.values()].find((u) => u.email === email) ?? null; }
  async getUserById(id: string) { return this.users.get(id) ?? null; }
  async createPublication(p: Publication) { this.publications.set(p.id, { ...p }); this.blocks.set(p.id, []); }
  async listPublications(ownerId: string) {
    return [...this.publications.values()].filter((p) => p.ownerId === ownerId && p.status !== 'deleted')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((p) => ({ ...p }));
  }
  async getPublication(id: string) { const p = this.publications.get(id); return p ? { ...p } : null; }
  async getPublicationByPublicId(publicId: string) {
    const p = [...this.publications.values()].find((x) => x.publicId === publicId);
    return p ? { ...p } : null;
  }
  async getBlocks(publicationId: string) {
    return (this.blocks.get(publicationId) || []).slice().sort((a, b) => a.position - b.position)
      .map((b) => ({ ...b, content: structuredClone(b.content) }));
  }
  async getOtherBlocks(ownerId: string, excludeId: string) {
    const out: Block[] = [];
    for (const p of this.publications.values()) {
      if (p.ownerId === ownerId && p.id !== excludeId && p.status !== 'deleted') out.push(...(await this.getBlocks(p.id)));
    }
    return out;
  }
  async replacePublication(ownerId: string, id: string, data: { title: string; description: string | null; templateId?: TemplateId | null; blocks: Block[]; version: number }): Promise<ReplaceResult> {
    const p = this.publications.get(id);
    if (!p || p.ownerId !== ownerId || p.status === 'deleted') return { kind: 'not_found' };
    if (p.status === 'revoked') return { kind: 'gone' };
    if (p.version !== data.version) return { kind: 'conflict', currentVersion: p.version };
    p.title = data.title; p.description = data.description; p.templateId = data.templateId ?? p.templateId ?? 'blank'; p.version += 1; p.updatedAt = new Date().toISOString();
    this.blocks.set(id, data.blocks.map((b) => ({ ...b, content: structuredClone(b.content) })));
    return { kind: 'ok', publication: { ...p } };
  }
  async updatePublication(id: string, fields: any) {
    const p = this.publications.get(id); if (!p) return null;
    Object.assign(p, fields, { updatedAt: new Date().toISOString() });
    return { ...p };
  }
  async deletePublication(id: string, mediaIdsToDelete: string[]) {
    this.blocks.delete(id); this.publications.delete(id);
    for (const mid of mediaIdsToDelete) this.media.delete(mid);
  }
  async createMedia(m: MediaAsset) { this.media.set(m.id, { ...m }); }
  async getMedia(id: string) { const m = this.media.get(id); return m ? { ...m } : null; }
  async getMediaByIds(ids: string[]) { return ids.map((i) => this.media.get(i)).filter(Boolean).map((m) => ({ ...m! })); }
  async setMediaStatus(id: string, status: MediaAsset['status']) { const m = this.media.get(id); if (m) m.status = status; }
  async createPasswordReset(r: PasswordReset) { this.resets.set(r.tokenHash, { ...r }); }
  async consumePasswordReset(tokenHash: string, newPasswordHash: string, now: Date) {
    const r = this.resets.get(tokenHash);
    if (!r || r.usedAt || new Date(r.expiresAt) <= now) return false;
    r.usedAt = now.toISOString();
    const u = this.users.get(r.userId); if (!u) return false;
    u.passwordHash = newPasswordHash;
    for (const other of this.resets.values()) if (other.userId === r.userId && !other.usedAt) other.usedAt = now.toISOString();
    return true;
  }
}
