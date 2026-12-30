import { describe, expect, it } from 'vitest';
import { PAGE_TEMPLATES } from '../src/lib/templates';

describe('page starter templates', () => {
  it('offers a career CV, profile, article, portfolio and invitation starter', () => {
    expect(PAGE_TEMPLATES.map((template) => template.id)).toEqual([
      'cv-professional', 'cv-modern', 'article', 'project-showcase', 'event-invitation',
    ]);
  });

  it('creates unique, ordered editable blocks for every template', () => {
    for (const template of PAGE_TEMPLATES) {
      const blocks = template.blocks();
      expect(blocks.length).toBeGreaterThan(0);
      expect(blocks.map((block) => block.position)).toEqual(blocks.map((_, i) => i));
      expect(new Set(blocks.map((block) => block.id)).size).toBe(blocks.length);
      expect(blocks.every((block) => ['text', 'image', 'audio', 'video'].includes(block.type))).toBe(true);
      expect(blocks.some((block) => block.type === 'text')).toBe(true);
    }
  });

  it('includes a profile-photo slot and core CV sections', () => {
    const cv = PAGE_TEMPLATES.find((template) => template.id === 'cv-professional');
    expect(cv).toBeDefined();
    const blocks = cv!.blocks();
    expect(blocks.some((block) => block.type === 'image')).toBe(true);
    const text = blocks.filter((block) => block.type === 'text')
      .flatMap((block) => (block.content as { nodes: Array<{ spans?: Array<{ text: string }> }> }).nodes)
      .flatMap((node) => node.spans ?? [])
      .map((span) => span.text)
      .join(' ');
    expect(text).toContain('Professional Profile');
    expect(text).toContain('Work Experience');
    expect(text).toContain('Education');
  });
});
