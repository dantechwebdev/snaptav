import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioContent, Block, ImageContent, ImageItem, Span, TemplateId, TextContent, TextNode, VideoContent } from '../types';
import { isSafeHref, nodesAreEmpty } from '../lib/text';
import { AudioPlayer, VideoPlayer } from './players';

function Spans({ spans }: { spans: Span[] }) {
  return (
    <>
      {spans.map((span, i) => {
        let node: React.ReactNode = span.text;
        if (span.underline) node = <u>{node}</u>;
        if (span.italic) node = <em>{node}</em>;
        if (span.bold) node = <strong>{node}</strong>;
        if (span.href && isSafeHref(span.href)) {
          node = (
            <a href={span.href} target="_blank" rel="noopener noreferrer" className="text-teal-700 underline dark:text-teal-300">
              {node}
            </a>
          );
        }
        return <span key={i}>{node}</span>;
      })}
    </>
  );
}

function TextBlock({ content }: { content: TextContent }) {
  if (nodesAreEmpty(content.nodes)) return null;
  return (
    <div className="leading-relaxed text-neutral-800 dark:text-neutral-100">
      {content.nodes.map((node: TextNode, i: number) => {
        const style = node.kind !== 'list' && node.align ? { textAlign: node.align } : undefined;
        switch (node.kind) {
          case 'heading': {
            const cls =
              node.level === 1
                ? 'mt-6 mb-3 text-3xl font-bold leading-tight first:mt-0'
                : node.level === 2
                  ? 'mt-5 mb-2 text-2xl font-bold leading-tight first:mt-0'
                  : 'mt-4 mb-2 text-xl font-semibold leading-snug first:mt-0';
            const Tag = `h${node.level}` as 'h1' | 'h2' | 'h3';
            return <Tag key={i} className={cls} style={style}><Spans spans={node.spans} /></Tag>;
          }
          case 'quote':
            return (
              <blockquote key={i} style={style} className="my-4 border-l-4 border-teal-600 pl-4 text-lg italic text-neutral-600 dark:border-teal-400 dark:text-neutral-300">
                <Spans spans={node.spans} />
              </blockquote>
            );
          case 'list': {
            const Tag = node.ordered ? 'ol' : 'ul';
            return (
              <Tag key={i} className={`my-3 space-y-1 pl-6 ${node.ordered ? 'list-decimal' : 'list-disc'}`}>
                {node.items.map((spans, j) => (
                  <li key={j}><Spans spans={spans} /></li>
                ))}
              </Tag>
            );
          }
          default:
            return (
              <p key={i} style={style} className="my-3 first:mt-0 last:mb-0">
                <Spans spans={node.spans} />
              </p>
            );
        }
      })}
    </div>
  );
}

function Lightbox({
  images,
  index,
  onClose,
  onIndex,
}: {
  images: ImageItem[];
  index: number;
  onClose: () => void;
  onIndex: (i: number) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const prev = useCallback(() => onIndex((index - 1 + images.length) % images.length), [index, images.length, onIndex]);
  const next = useCallback(() => onIndex((index + 1) % images.length), [index, images.length, onIndex]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose, prev, next]);

  const image = images[index];
  if (!image) return null;
  const navBtn =
    'inline-flex min-h-11 min-w-11 items-center justify-center rounded-full bg-neutral-800 px-4 text-white hover:bg-neutral-700';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image ${index + 1} of ${images.length}${image.caption ? `: ${image.caption}` : ''}`}
      className="print-hide fixed inset-0 z-50 flex flex-col bg-black/95 p-4"
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
        <span className="text-sm text-neutral-300">{index + 1} / {images.length}</span>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close image viewer" className={navBtn}>
          ✕ Close
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center py-4" onClick={(e) => e.stopPropagation()}>
        <img
          src={image.viewUrl}
          alt={image.description || image.caption || image.filename || 'Image'}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
      </div>
      <div className="mx-auto w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
        {(image.caption || image.description) && (
          <div className="mb-3 text-center text-neutral-200">
            {image.caption && <div className="font-medium">{image.caption}</div>}
            {image.description && <div className="text-sm text-neutral-400">{image.description}</div>}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {images.length > 1 && (
            <>
              <button type="button" onClick={prev} aria-label="Previous image" className={navBtn}>← Prev</button>
              <button type="button" onClick={next} aria-label="Next image" className={navBtn}>Next →</button>
            </>
          )}
          {(image.downloadUrl || image.viewUrl) && (
            <a href={image.downloadUrl || image.viewUrl} download={image.filename} className={`${navBtn} bg-teal-700 hover:bg-teal-600`}>
              ↓ Download original
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

function ImageBlock({ content, zipUrl }: { content: ImageContent; zipUrl?: string }) {
  const [lightbox, setLightbox] = useState<number | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const images = content.images.filter((im) => im.viewUrl);
  if (!images.length) return null;

  // Profile portrait (CV templates): centred, no download/ZIP/lightbox chrome.
  if (content.role === 'profile') {
    const image = images[0];
    return (
      <figure className="profile-photo">
        <img
          src={image.viewUrl}
          alt={image.description || image.caption || 'Profile photo'}
          className="profile-photo-img"
        />
        {(image.caption || image.description) && (
          <figcaption className="mt-2 text-center text-sm text-neutral-600 dark:text-neutral-300">
            {image.caption && <span className="block font-medium text-neutral-800 dark:text-neutral-100">{image.caption}</span>}
            {image.description && <span className="block">{image.description}</span>}
          </figcaption>
        )}
      </figure>
    );
  }

  const scrollBy = (dir: 1 | -1) => {
    const el = scrollerRef.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };

  const figure = (image: ImageItem, i: number, imgCls: string) => (
    <figure key={`${image.assetId}-${i}`} className="min-w-0">
      <button
        type="button"
        onClick={() => setLightbox(i)}
        aria-label={`View image ${i + 1} of ${images.length}${image.caption ? `: ${image.caption}` : ''} full size`}
        className="image-view-button block w-full overflow-hidden rounded-xl"
      >
        <img
          src={image.viewUrl}
          alt={image.description || image.caption || image.filename || `Image ${i + 1}`}
          loading="lazy"
          className={imgCls}
        />
      </button>
      <figcaption className="mt-1.5 flex items-start justify-between gap-2">
        <span className="min-w-0 text-sm text-neutral-600 dark:text-neutral-300">
          {image.caption && <span className="block font-medium text-neutral-800 dark:text-neutral-100">{image.caption}</span>}
          {image.description && <span className="block">{image.description}</span>}
        </span>
        {(image.downloadUrl || image.viewUrl) && (
          <a
            href={image.downloadUrl || image.viewUrl}
            download={image.filename}
            aria-label={`Download image ${i + 1}${image.filename ? ` (${image.filename})` : ''} original`}
            className="print-hide inline-flex min-h-10 shrink-0 items-center rounded-full border border-neutral-300 px-3 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            ↓ Download
          </a>
        )}
      </figcaption>
    </figure>
  );

  return (
    <div>
      {content.layout === 'grid' && (
        <div className={`grid gap-3 ${images.length === 1 ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {images.map((im, i) => figure(im, i, 'aspect-square w-full object-cover'))}
        </div>
      )}
      {content.layout === 'stack' && (
        <div className="space-y-5">{images.map((im, i) => figure(im, i, 'w-full rounded-xl object-contain'))}</div>
      )}
      {content.layout === 'carousel' && (
        <div>
          <div ref={scrollerRef} className="carousel-track no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
            {images.map((im, i) => (
              <div key={`${im.assetId}-${i}`} className="w-[85%] shrink-0 snap-center sm:w-[70%]">
                {figure(im, i, 'aspect-[4/3] w-full object-cover')}
              </div>
            ))}
          </div>
          {images.length > 1 && (
            <div className="print-hide mt-2 flex justify-center gap-2">
              <button type="button" onClick={() => scrollBy(-1)} aria-label="Scroll images back" className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-4 text-sm font-medium dark:border-neutral-700">
                ← Prev
              </button>
              <button type="button" onClick={() => scrollBy(1)} aria-label="Scroll images forward" className="inline-flex min-h-11 items-center rounded-full border border-neutral-300 px-4 text-sm font-medium dark:border-neutral-700">
                Next →
              </button>
            </div>
          )}
        </div>
      )}
      {zipUrl && images.length >= 1 && (
        <div className="mt-3">
          <a
            href={zipUrl}
            download
            className="print-hide inline-flex min-h-11 items-center rounded-full bg-teal-700 px-5 text-sm font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            ↓ Download all images (ZIP)
          </a>
        </div>
      )}
      {lightbox !== null && (
        <Lightbox images={images} index={lightbox} onClose={() => setLightbox(null)} onIndex={setLightbox} />
      )}
    </div>
  );
}

export interface RendererProps {
  title: string;
  description?: string | null;
  blocks: Block[];
  /** Compute the gallery ZIP URL for an image block (public or owner route). */
  zipUrlFor?: (blockId: string) => string | undefined;
  /** In editor preview, show placeholders for empty media blocks. */
  showEmpty?: boolean;
  hideHeader?: boolean;
  templateId?: TemplateId | null;
}

/** The single renderer shared by the public page and the editor preview. */
export function PublicationRenderer({ title, description, blocks, zipUrlFor, showEmpty, hideHeader, templateId }: RendererProps) {
  const sorted = [...blocks].sort((a, b) => a.position - b.position);
  return (
    <article className={templateId && templateId !== 'blank' ? 'snaptav-template snaptav-template-' + templateId : undefined} data-template={templateId ?? 'blank'}>
      {!hideHeader && (
        <header className="pub-header mb-6">
          <h1 className="text-3xl font-bold leading-tight text-neutral-900 dark:text-white sm:text-4xl">
            {title || 'Untitled'}
          </h1>
          {description && <p className="mt-2 text-lg text-neutral-600 dark:text-neutral-300">{description}</p>}
        </header>
      )}
      <div className="pub-blocks space-y-8">
        {sorted.map((block) => {
          switch (block.type) {
            case 'text':
              return <TextBlock key={block.id} content={block.content as TextContent} />;
            case 'image': {
              const content = block.content as ImageContent;
              if (!content.images.some((im) => im.viewUrl)) {
                return showEmpty ? <EmptyNote key={block.id} label="No images added yet." /> : null;
              }
              return <ImageBlock key={block.id} content={content} zipUrl={zipUrlFor?.(block.id)} />;
            }
            case 'audio': {
              const c = block.content as AudioContent;
              if (!c.viewUrl) return showEmpty ? <EmptyNote key={block.id} label="No audio added yet." /> : null;
              return (
                <AudioPlayer
                  key={block.id}
                  src={c.viewUrl}
                  title={c.title}
                  description={c.description}
                  downloadUrl={c.downloadUrl || c.viewUrl}
                  coverUrl={c.coverUrl}
                />
              );
            }
            case 'video': {
              const c = block.content as VideoContent;
              if (!c.viewUrl) return showEmpty ? <EmptyNote key={block.id} label="No video added yet." /> : null;
              return (
                <VideoPlayer
                  key={block.id}
                  src={c.viewUrl}
                  title={c.title}
                  description={c.description}
                  downloadUrl={c.downloadUrl || c.viewUrl}
                  posterUrl={c.posterUrl}
                />
              );
            }
            default:
              return null;
          }
        })}
      </div>
    </article>
  );
}

function EmptyNote({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-dashed border-neutral-300 px-4 py-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
      {label}
    </div>
  );
}
