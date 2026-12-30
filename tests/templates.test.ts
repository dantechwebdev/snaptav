import { describe, expect, it, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import request from 'supertest';
import { PAGE_TEMPLATES } from '../src/lib/templates';
import { TEMPLATE_IDS } from '../src/types';
import { TEMPLATE_IDS as SERVER_TEMPLATE_IDS, sanitizeBlocks } from '../server/logic.js';
import { createApp } from '../server/app.js';
import { MemoryStore } from '../server/store.js';
import type { Storage } from '../server/storage.js';

const headingTexts = (blocks: ReturnType<(typeof PAGE_TEMPLATES)[number]['blocks']>) =>
  blocks.flatMap((b) =>
    b.type === 'text'
      ? (b.content as { nodes: Array<{ kind: string; spans?: Array<{ text: string; href?: string }> }> }).nodes
          .filter((n) => n.kind === 'heading')
          .flatMap((n) => (n.spans ?? []).map((s) => s.text))
      : [],
  );

describe('page starter templates', () => {
  it('offers a career CV, profile, article, portfolio and invitation starter', () => {
    expect(PAGE_TEMPLATES.map((template) => template.id)).toEqual([
      'cv-professional', 'cv-modern', 'article', 'project-showcase', 'event-invitation',
    ]);
  });

  it('template IDs match across frontend, server and CSS', () => {
    expect([...TEMPLATE_IDS]).toEqual([...SERVER_TEMPLATE_IDS]);
    expect(PAGE_TEMPLATES.map((t) => t.id)).toEqual(TEMPLATE_IDS.filter((id) => id !== 'blank'));
    const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
    for (const id of TEMPLATE_IDS.filter((i) => i !== 'blank')) {
      expect(css).toContain(`.snaptav-template-${id}`);
      expect(css).toContain(`.dark .snaptav-template-${id}`);
    }
  });

  it('creates unique, ordered editable blocks for every template', () => {
    for (const template of PAGE_TEMPLATES) {
      const blocks = template.blocks();
      expect(blocks.length).toBeGreaterThan(2);
      expect(blocks.map((block) => block.position)).toEqual(blocks.map((_, i) => i));
      expect(new Set(blocks.map((block) => block.id)).size).toBe(blocks.length);
      expect(blocks.every((block) => ['text', 'image', 'audio', 'video'].includes(block.type))).toBe(true);
      expect(blocks.some((block) => block.type === 'text')).toBe(true);
    }
  });

  it('never repeats the publication title as a seeded heading', () => {
    for (const template of PAGE_TEMPLATES) {
      expect(headingTexts(template.blocks())).not.toContain(template.title);
    }
  });

  it('CV templates: name is the title, profile-photo role, section blocks, contact links', () => {
    for (const id of ['cv-professional', 'cv-modern']) {
      const cv = PAGE_TEMPLATES.find((t) => t.id === id)!;
      expect(cv.title).toMatch(/Your (Full )?Name/);
      const blocks = cv.blocks();
      const profile = blocks.find(
        (b) => b.type === 'image' && (b.content as { role?: string }).role === 'profile',
      );
      expect(profile).toBeDefined();
      // Sections are separate blocks, not one mega text block.
      expect(blocks.filter((b) => b.type === 'text').length).toBeGreaterThanOrEqual(5);
      const hrefs = blocks.flatMap((b) =>
        b.type === 'text'
          ? (b.content as { nodes: Array<{ spans?: Array<{ href?: string }> }> }).nodes
              .flatMap((n) => (n.spans ?? []).map((s) => s.href).filter(Boolean))
          : [],
      );
      expect(hrefs.some((href) => href!.startsWith('mailto:'))).toBe(true);
      expect(hrefs.some((href) => href!.startsWith('tel:'))).toBe(true);
    }
    const cv = PAGE_TEMPLATES.find((t) => t.id === 'cv-professional')!;
    const headings = headingTexts(cv.blocks());
    expect(headings).toContain('Professional Profile');
    expect(headings).toContain('Work Experience');
    expect(headings).toContain('Education');
  });

  it('server sanitisation preserves profile role and tel/mailto hrefs', () => {
    const result = sanitizeBlocks([
      { id: 'a', type: 'image', position: 0, content: { layout: 'stack', role: 'profile', images: [] } },
      {
        id: 'b', type: 'text', position: 1,
        content: { nodes: [{ kind: 'paragraph', spans: [
          { text: 'call', href: 'tel:+2340000000000' },
          { text: 'mail', href: 'mailto:a@example.com' },
          { text: 'evil', href: 'javascript:alert(1)' },
        ] }] },
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect((result.blocks[0].content as { role?: string }).role).toBe('profile');
    const spans = (result.blocks[1].content as { nodes: Array<{ spans: Array<{ href?: string }> }> }).nodes[0].spans;
    expect(spans[0].href).toBe('tel:+2340000000000');
    expect(spans[1].href).toBe('mailto:a@example.com');
    expect(spans[2].href).toBeUndefined();
  });
});

describe('print CSS regression (C1/H3)', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  const printCss = css.slice(css.indexOf('@media print'));

  it('does not hide the publication header or images with unscoped selectors', () => {
    expect(printCss).not.toMatch(/\.public-page header\s*[,{]/);
    expect(printCss).not.toMatch(/\.public-page button\s*[,{]/);
    expect(printCss).not.toMatch(/\.public-page footer\s*[,{]/);
  });

  it('hides only chrome/controls and keeps image buttons visible', () => {
    expect(printCss).toContain('.public-page > header');
    expect(printCss).toContain('.public-page > footer');
    expect(printCss).toContain('.print-hide');
    expect(printCss).toContain('.player-controls');
    expect(printCss).toMatch(/\.image-view-button\s*\{\s*display:\s*block\s*!important/);
    expect(printCss).toContain('.carousel-track');
    expect(printCss).toContain('a[href^="http"]::after');
  });
});

describe('templateId API round-trip', () => {
  let app: any;
  beforeEach(() => {
    const storage: Storage = {
      configured: false,
      async presignPut() { return ''; },
      async presignGet() { return ''; },
      async head() { return null; },
      async getStream() { throw new Error('no storage'); },
      async deleteObjects() { /* noop */ },
    } as Storage;
    app = createApp({ store: new MemoryStore(), storage, secret: 'test-secret', appUrl: 'https://app.test' });
  });

  it('create with template, PUT preserve-on-omit, PUT change, public payload, invalid rejected', async () => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/register')
      .send({ email: 'cv@test.com', password: 'password123', name: 'CV' })).status).toBe(201);

    const bad = await agent.post('/api/publications').send({ title: 'X', templateId: 'not-a-template' });
    expect(bad.status).toBe(400);

    const created = await agent.post('/api/publications')
      .send({ title: 'Your Full Name', templateId: 'cv-professional' });
    expect(created.status).toBe(201);
    expect(created.body.publication.templateId).toBe('cv-professional');
    const pub = created.body.publication;
    const blocks = [{ id: 'b1', type: 'text', position: 0, content: { nodes: [{ kind: 'paragraph', spans: [{ text: 'Hello' }] }] } }];

    // Older client omits templateId: must preserve, not reset to blank.
    const put1 = await agent.put(`/api/publications/${pub.id}`)
      .send({ title: 'Ada Lovelace', description: 'Engineer', blocks, version: pub.version });
    expect(put1.status).toBe(200);
    expect(put1.body.publication.templateId).toBe('cv-professional');

    const got = await agent.get(`/api/publications/${pub.id}`);
    expect(got.body.publication.templateId).toBe('cv-professional');

    // Explicit change (including back to blank) is honoured; invalid is rejected.
    const put2 = await agent.put(`/api/publications/${pub.id}`).send({
      title: 'Ada Lovelace', description: 'Engineer', templateId: 'cv-modern',
      blocks, version: put1.body.publication.version,
    });
    expect(put2.body.publication.templateId).toBe('cv-modern');
    const putBad = await agent.put(`/api/publications/${pub.id}`).send({
      title: 'Ada', blocks, templateId: 'bogus', version: put2.body.publication.version,
    });
    expect(putBad.status).toBe(400);

    const published = await agent.post(`/api/publications/${pub.id}/publish`).send({ lifespan: '7d' });
    expect(published.status).toBe(200);
    const publicId = published.body.publication.publicId;
    const pubRes = await request(app).get(`/api/public/${publicId}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.publication.templateId).toBe('cv-modern');
  });
});
