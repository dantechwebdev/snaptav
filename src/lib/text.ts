import type { Align, Span, TextNode } from '../types';

export function isSafeHref(href: string): boolean {
  return /^(https?:|mailto:|tel:)/i.test(href.trim());
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function spanToHtml(span: Span): string {
  let html = escapeHtml(span.text);
  if (span.underline) html = `<u>${html}</u>`;
  if (span.italic) html = `<em>${html}</em>`;
  if (span.bold) html = `<strong>${html}</strong>`;
  if (span.href && isSafeHref(span.href)) {
    html = `<a href="${escapeHtml(span.href)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
  }
  return html;
}

function alignAttr(align?: Align): string {
  return align && align !== 'left' ? ` style="text-align:${align}"` : '';
}

/** Build editor HTML from structured nodes (all text escaped). */
export function nodesToHtml(nodes: TextNode[]): string {
  if (!nodes.length) return '<p><br></p>';
  return nodes
    .map((node) => {
      switch (node.kind) {
        case 'heading':
          return `<h${node.level}${alignAttr(node.align)}>${node.spans.map(spanToHtml).join('') || '<br>'}</h${node.level}>`;
        case 'quote':
          return `<blockquote${alignAttr(node.align)}>${node.spans.map(spanToHtml).join('') || '<br>'}</blockquote>`;
        case 'list': {
          const tag = node.ordered ? 'ol' : 'ul';
          const items = node.items.map((spans) => `<li>${spans.map(spanToHtml).join('') || '<br>'}</li>`).join('');
          return `<${tag}>${items}</${tag}>`;
        }
        default:
          return `<p${alignAttr(node.align)}>${node.spans.map(spanToHtml).join('') || '<br>'}</p>`;
      }
    })
    .join('');
}

interface SpanStyle { bold?: boolean; italic?: boolean; underline?: boolean; href?: string }

function collectSpans(node: Node, style: SpanStyle, out: Span[]): void {
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? '';
      if (text) out.push({ text, ...style });
      return;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') return;
    const next: SpanStyle = { ...style };
    if (tag === 'b' || tag === 'strong') next.bold = true;
    if (tag === 'i' || tag === 'em') next.italic = true;
    if (tag === 'u') next.underline = true;
    if (tag === 'a') {
      const href = el.getAttribute('href') ?? '';
      if (isSafeHref(href)) next.href = href;
    }
    // Inline styles some browsers produce instead of semantic tags.
    const fw = el.style?.fontWeight;
    if (fw === 'bold' || Number(fw) >= 600) next.bold = true;
    if (el.style?.fontStyle === 'italic') next.italic = true;
    if (el.style?.textDecorationLine?.includes('underline') || el.style?.textDecoration?.includes('underline')) {
      next.underline = true;
    }
    collectSpans(el, next, out);
  });
}

function spansOf(el: HTMLElement): Span[] {
  const out: Span[] = [];
  collectSpans(el, {}, out);
  // Merge adjacent spans with identical formatting.
  const merged: Span[] = [];
  for (const span of out) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      !!prev.bold === !!span.bold &&
      !!prev.italic === !!span.italic &&
      !!prev.underline === !!span.underline &&
      prev.href === span.href
    ) {
      prev.text += span.text;
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}

function alignOf(el: HTMLElement): Align | undefined {
  const a = (el.style?.textAlign || el.getAttribute('align') || '').toLowerCase();
  if (a === 'center' || a === 'right') return a;
  return undefined;
}

/** Serialize the contentEditable DOM back into structured nodes. */
export function domToNodes(root: HTMLElement): TextNode[] {
  const nodes: TextNode[] = [];
  const pushParagraph = (spans: Span[], align?: Align) => {
    if (spans.length && spans.some((s) => s.text.trim() !== '')) {
      nodes.push({ kind: 'paragraph', align, spans });
    }
  };

  const walk = (parent: Node) => {
    parent.childNodes.forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.textContent ?? '';
        if (text.trim()) pushParagraph([{ text }]);
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return;
      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
        const spans = spansOf(el);
        if (spans.some((s) => s.text.trim())) {
          nodes.push({ kind: 'heading', level: Number(tag[1]) as 1 | 2 | 3, align: alignOf(el), spans });
        }
      } else if (tag === 'blockquote') {
        // A blockquote may contain paragraphs; flatten to one quote node per block child.
        const blockChildren = Array.from(el.children).filter((c) =>
          ['p', 'div', 'h1', 'h2', 'h3'].includes(c.tagName.toLowerCase()),
        );
        if (blockChildren.length) {
          blockChildren.forEach((c) => {
            const spans = spansOf(c as HTMLElement);
            if (spans.some((s) => s.text.trim())) nodes.push({ kind: 'quote', align: alignOf(el), spans });
          });
        } else {
          const spans = spansOf(el);
          if (spans.some((s) => s.text.trim())) nodes.push({ kind: 'quote', align: alignOf(el), spans });
        }
      } else if (tag === 'ul' || tag === 'ol') {
        const items: Span[][] = [];
        el.querySelectorAll(':scope > li').forEach((li) => items.push(spansOf(li as HTMLElement)));
        const nonEmpty = items.filter((spans) => spans.some((s) => s.text.trim()));
        if (nonEmpty.length) nodes.push({ kind: 'list', ordered: tag === 'ol', items: nonEmpty });
      } else if (tag === 'p' || tag === 'div' || tag === 'section' || tag === 'article') {
        // If it wraps block-level children, recurse instead of flattening.
        const hasBlockChild = Array.from(el.children).some((c) =>
          ['p', 'div', 'ul', 'ol', 'blockquote', 'h1', 'h2', 'h3'].includes(c.tagName.toLowerCase()),
        );
        if (hasBlockChild) walk(el);
        else pushParagraph(spansOf(el), alignOf(el));
      } else if (tag === 'br') {
        // ignore stray breaks
      } else {
        // Inline element at top level (e.g. a bare <strong>).
        const spans: Span[] = [];
        collectSpans(el.parentNode ?? el, {}, spans);
        // Only handle once: if this is the first inline sibling.
        if (el.previousSibling == null || el.previousSibling.nodeType === Node.ELEMENT_NODE) {
          // Handled by wrapping below in practice; keep simple and push its own spans.
          pushParagraph(spansOf(el));
        }
      }
    });
  };

  walk(root);
  return nodes;
}

export function nodesAreEmpty(nodes: TextNode[]): boolean {
  return nodes.every((n) => {
    if (n.kind === 'list') return n.items.every((spans) => spans.every((s) => !s.text.trim()));
    return n.spans.every((s) => !s.text.trim());
  });
}
