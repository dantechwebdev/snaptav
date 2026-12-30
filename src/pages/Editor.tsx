import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AudioContent, Block, BlockContent, BlockType, ImageContent, Lifespan, Publication, TextContent, VideoContent,
} from '../types';
import { ApiError, api, errorMessage, formatDate, uid } from '../lib/api';
import { Link, navigate } from '../lib/router';
import { ThemeControl } from '../lib/theme';
import { nodesAreEmpty } from '../lib/text';
import { dangerBtn, errorBox, ghostBtn, inputCls, labelCls, primaryBtn } from '../lib/ui';
import { PublicationRenderer } from '../components/PublicationRenderer';
import { TextEditor } from '../components/TextEditor';
import { AudioBlockEditor, ImageBlockEditor, VideoBlockEditor, type PendingReporter } from '../components/MediaEditors';
import { PAGE_TEMPLATES } from '../lib/templates';
import type { TemplateId } from '../types';

const BLOCK_META: { type: BlockType; icon: string; label: string; hint: string }[] = [
  { type: 'text', icon: '✎', label: 'Text', hint: 'Headings, paragraphs, lists, quotes' },
  { type: 'image', icon: '🖼', label: 'Images', hint: 'Upload photos or take a picture' },
  { type: 'audio', icon: '🎵', label: 'Audio', hint: 'Upload a file or record your voice' },
  { type: 'video', icon: '🎬', label: 'Video', hint: 'Upload a clip or record with camera' },
];

const LIFESPANS: { value: Lifespan; label: string; hint: string }[] = [
  { value: '1h', label: '1 hour', hint: 'For quick, sensitive shares' },
  { value: '24h', label: '24 hours', hint: 'Gone tomorrow' },
  { value: '3d', label: '3 days', hint: '' },
  { value: '7d', label: '7 days', hint: 'One week' },
  { value: '30d', label: '30 days', hint: 'One month' },
  { value: 'permanent', label: 'Permanent', hint: 'Stays until you revoke or delete it' },
];

function emptyBlock(type: BlockType, position: number): Block {
  const content: BlockContent =
    type === 'text' ? { nodes: [] }
    : type === 'image' ? { layout: 'grid', images: [] }
    : {};
  return { id: uid(), type, position, content };
}

/** Strip transient URLs (blob:/presigned) before saving; the server re-injects fresh ones. */
function sanitizeBlocks(blocks: Block[]): Block[] {
  return blocks.map((block, i) => {
    let content: BlockContent = block.content;
    if (block.type === 'image') {
      const c = block.content as ImageContent;
      content = {
        layout: c.layout,
        ...(c.role === 'profile' ? { role: 'profile' as const } : {}),
        images: c.images
          .filter((im) => im.assetId)
          .map((im) => ({
            assetId: im.assetId,
            derivativeAssetId: im.derivativeAssetId,
            caption: im.caption ?? '',
            description: im.description ?? '',
            filename: im.filename,
          })),
      };
    } else if (block.type === 'audio') {
      const c = block.content as AudioContent;
      content = { assetId: c.assetId, coverAssetId: c.coverAssetId, title: c.title ?? '', description: c.description ?? '', filename: c.filename };
    } else if (block.type === 'video') {
      const c = block.content as VideoContent;
      content = { assetId: c.assetId, posterAssetId: c.posterAssetId, title: c.title ?? '', description: c.description ?? '', filename: c.filename };
    }
    return { id: block.id, type: block.type, position: i, content };
  });
}

function blockHasContent(block: Block): boolean {
  switch (block.type) {
    case 'text': return !nodesAreEmpty((block.content as TextContent).nodes);
    case 'image': return (block.content as ImageContent).images.length > 0;
    case 'audio': return !!(block.content as AudioContent).assetId;
    case 'video': return !!(block.content as VideoContent).assetId;
  }
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export function EditorPage({ id }: { id: string }) {
  const [pub, setPub] = useState<Publication | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [templateId, setTemplateId] = useState<TemplateId>('blank');
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [chooserOpen, setChooserOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [lifespan, setLifespan] = useState<Lifespan>('7d');
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const templatesBtnRef = useRef<HTMLButtonElement>(null);
  const templatesDialogRef = useRef<HTMLDivElement>(null);
  const templatesCloseRef = useRef<HTMLButtonElement>(null);

  const versionRef = useRef(0);
  const changeCounter = useRef(0);
  const savedCounter = useRef(0);
  const timerRef = useRef<number | null>(null);
  const stateRef = useRef({ title, description, templateId, blocks });
  stateRef.current = { title, description, templateId, blocks };
  const saveStateRef = useRef(saveState);
  saveStateRef.current = saveState;

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const { publication } = await api<{ publication: Publication }>(`/api/publications/${id}`);
      setPub(publication);
      setTitle(publication.title ?? '');
      setDescription(publication.description ?? '');
      setTemplateId((publication.templateId ?? 'blank') as TemplateId);
      setBlocks([...(publication.blocks ?? [])].sort((a, b) => a.position - b.position));
      versionRef.current = publication.version;
      changeCounter.current = 0;
      savedCounter.current = 0;
      setSaveState('saved');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { navigate('/login'); return; }
      setLoadError(errorMessage(err, 'Could not load this publication.'));
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  // Template dialog: initial focus, Escape to close, Tab trap, focus restore.
  useEffect(() => {
    if (!templatesOpen) return;
    templatesCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setTemplatesOpen(false); return; }
      if (e.key !== 'Tab' || !templatesDialogRef.current) return;
      const focusable = [...templatesDialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )];
      if (!focusable.length) return;
      const first = focusable[0]; const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      templatesBtnRef.current?.focus();
    };
  }, [templatesOpen]);

  const save = useCallback(async (): Promise<boolean> => {
    if (saveStateRef.current === 'conflict') return false;
    if (changeCounter.current === savedCounter.current) return true;
    const counterAtStart = changeCounter.current;
    const { title: t, description: d, templateId: template, blocks: b } = stateRef.current;
    setSaveState('saving');
    try {
      const { publication } = await api<{ publication: Publication }>(`/api/publications/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: t, description: d, templateId: template, blocks: sanitizeBlocks(b), version: versionRef.current }),
      });
      versionRef.current = publication.version;
      savedCounter.current = counterAtStart;
      if (changeCounter.current !== counterAtStart) {
        setSaveState('dirty');
        scheduleSaveRef.current();
      } else {
        setSaveState('saved');
      }
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setSaveState('conflict');
      } else {
        setSaveState('error');
      }
      return false;
    }
  }, [id]);

  const scheduleSave = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => { void save(); }, 800);
  }, [save]);
  const scheduleSaveRef = useRef(scheduleSave);
  scheduleSaveRef.current = scheduleSave;

  const markDirty = useCallback(() => {
    changeCounter.current += 1;
    if (saveStateRef.current !== 'conflict') setSaveState('dirty');
    scheduleSave();
  }, [scheduleSave]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (changeCounter.current !== savedCounter.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const reportPending: PendingReporter = useCallback((key, pending) => {
    setPendingKeys((prev) => {
      if (pending === prev.has(key)) return prev;
      const next = new Set(prev);
      if (pending) next.add(key); else next.delete(key);
      return next;
    });
  }, []);

  const updateBlocks = (next: Block[]) => { setBlocks(next); markDirty(); };
  const updateBlockContent = (blockId: string, content: BlockContent) => {
    setBlocks((prev) => prev.map((b) => (b.id === blockId ? { ...b, content } : b)));
    markDirty();
  };

  const addBlock = (type: BlockType) => {
    updateBlocks([...blocks, emptyBlock(type, blocks.length)]);
    setChooserOpen(false);
  };

  const isLivePublished = pub?.status === 'published' && !!pub.publicId;

  const applyTemplate = (id: TemplateId) => {
    // Removing template styling never touches content and is always safe.
    if (id === 'blank') {
      if (templateId !== 'blank') { setTemplateId('blank'); markDirty(); }
      setTemplatesOpen(false);
      return;
    }
    const template = PAGE_TEMPLATES.find((item) => item.id === id);
    if (!template) return;
    // Autosave would push placeholder sample content straight to the live link.
    if (isLivePublished) {
      window.alert(
        'This page is live, so a template cannot be applied here — autosave would replace your published page with sample content. ' +
        'Revoke the link first, or create a new publication and apply the template there.',
      );
      return;
    }
    const hasContent = blocks.length > 0 || title.trim() !== '' || description.trim() !== '';
    if (hasContent && !window.confirm(
      'Replace the current title, description and blocks with this template? Your current content will be removed.',
    )) return;
    setTitle(template.title);
    setDescription(template.subtitle);
    setTemplateId(template.id);
    setBlocks(template.blocks());
    setPendingKeys(new Set()); // uploads belonged to the replaced blocks
    setChooserOpen(false);
    setTemplatesOpen(false);
    markDirty();
  };

  const moveBlock = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= blocks.length) return;
    const next = [...blocks];
    [next[index], next[target]] = [next[target], next[index]];
    updateBlocks(next);
  };

  const duplicateBlock = (index: number) => {
    const copy: Block = JSON.parse(JSON.stringify(blocks[index])) as Block;
    copy.id = uid();
    const next = [...blocks];
    next.splice(index + 1, 0, copy);
    updateBlocks(next);
  };

  const deleteBlock = (index: number) => {
    const block = blocks[index];
    if (!window.confirm(`Delete this ${block.type} block?`)) return;
    setPendingKeys((prev) => new Set([...prev].filter((k) => !k.startsWith(`${block.id}:`))));
    updateBlocks(blocks.filter((_, i) => i !== index));
  };

  const onDragOverBlock = (overId: string) => {
    if (!dragId || dragId === overId) return;
    const from = blocks.findIndex((b) => b.id === dragId);
    const to = blocks.findIndex((b) => b.id === overId);
    if (from < 0 || to < 0) return;
    const next = [...blocks];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setBlocks(next);
  };

  const flushSave = async (): Promise<boolean> => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    let attempts = 0;
    while (changeCounter.current !== savedCounter.current && attempts < 5) {
      attempts += 1;
      const ok = await save();
      if (!ok) return false;
    }
    return changeCounter.current === savedCounter.current;
  };

  const publish = async () => {
    setPublishError(null);
    if (pendingKeys.size > 0) {
      setPublishError('Wait for uploads to finish (or remove failed uploads) before publishing.');
      return;
    }
    if (!blocks.some(blockHasContent)) {
      setPublishError('Add at least one block with content before publishing.');
      return;
    }
    setPublishing(true);
    try {
      const wasRevoked = pub?.status === 'revoked';
      const saved = wasRevoked ? true : await flushSave();
      if (!saved) {
        setPublishError(
          saveStateRef.current === 'conflict'
            ? 'This publication was changed elsewhere. Reload before publishing.'
            : 'Your latest changes could not be saved. Check your connection and try again.',
        );
        return;
      }
      const { publication } = await api<{ publication: Publication }>(`/api/publications/${id}/publish`, {
        method: 'POST', body: JSON.stringify({ lifespan }),
      });
      setPub(publication);
      versionRef.current = publication.version;
      if (wasRevoked) await flushSave(); // now live again: persist any edits made while revoked
      if (publication.publicId) {
        setPublishedUrl(`${window.location.origin}/p/${publication.publicId}`);
      }
    } catch (err) {
      setPublishError(errorMessage(err, 'Publishing failed. Please try again.'));
    } finally {
      setPublishing(false);
    }
  };

  const revoke = async () => {
    if (!window.confirm('Revoke the public link? Anyone with the link will no longer be able to open this page.')) return;
    try {
      const { publication } = await api<{ publication: Publication }>(`/api/publications/${id}/revoke`, {
        method: 'POST', body: '{}',
      });
      setPub((p) => ({ ...(p as Publication), ...publication }));
    } catch (err) {
      window.alert(errorMessage(err, 'Could not revoke the link.'));
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('Copy this link:', text);
    }
  };

  const share = async (url: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: title || 'SnaPTAV', url });
        return;
      } catch { /* user cancelled; fall through to copy */ }
    }
    await copyText(url);
  };

  if (loadError) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
        <p role="alert" className={errorBox}>{loadError}</p>
        <div className="mt-6 flex justify-center gap-2">
          <button type="button" onClick={() => void load()} className={primaryBtn}>Try again</button>
          <Link to="/dashboard" className={ghostBtn}>Back to my publications</Link>
        </div>
      </main>
    );
  }

  if (!pub) {
    return <main className="px-4 py-20 text-center text-neutral-500 dark:text-neutral-400" role="status">Loading editor…</main>;
  }

  const isPublished = pub.status === 'published' && !!pub.publicId;
  const publicUrl = pub.publicId ? `${window.location.origin}/p/${pub.publicId}` : null;
  const zipUrlFor = (blockId: string) =>
    isPublished
      ? `/api/public/${pub.publicId}/blocks/${blockId}/zip`
      : `/api/publications/${id}/blocks/${blockId}/zip`;

  const saveLabel =
    saveState === 'saving' ? 'Saving…'
    : saveState === 'saved' ? 'Saved ✓'
    : saveState === 'dirty' ? 'Unsaved changes'
    : saveState === 'error' ? 'Save failed'
    : 'Changed elsewhere';

  const chooser = (
    <div className="grid grid-cols-2 gap-3" role="group" aria-label="Choose a block type">
      {BLOCK_META.map((meta) => (
        <button
          key={meta.type}
          type="button"
          onClick={() => addBlock(meta.type)}
          className="min-h-24 rounded-2xl border border-neutral-300 bg-white p-4 text-left hover:border-teal-600 hover:bg-teal-50 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-teal-400 dark:hover:bg-teal-950"
        >
          <span aria-hidden="true" className="text-2xl">{meta.icon}</span>
          <span className="mt-1 block font-semibold text-neutral-900 dark:text-white">{meta.label}</span>
          <span className="mt-0.5 block text-sm text-neutral-500 dark:text-neutral-400">{meta.hint}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <Link to="/dashboard" className="inline-flex min-h-11 items-center text-sm font-medium text-neutral-600 hover:underline dark:text-neutral-300">
            ← My publications
          </Link>
          <span role="status" aria-live="polite" className={`text-sm ${saveState === 'error' || saveState === 'conflict' ? 'font-medium text-red-700 dark:text-red-400' : 'text-neutral-500 dark:text-neutral-400'}`}>
            {saveLabel}
          </span>
          {saveState === 'error' && (
            <button type="button" onClick={() => void save()} className="min-h-11 text-sm font-medium text-teal-700 underline dark:text-teal-300">
              Retry save
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <ThemeControl compact />
            <button type="button" onClick={() => setPreviewOpen(true)} className={ghostBtn}>Preview</button>
            <button
              type="button"
              onClick={() => { setPublishError(null); setPublishedUrl(null); setPublishOpen(true); }}
              className={primaryBtn}
            >
              {isPublished ? 'Publish update' : 'Publish'}
            </button>
          </div>
        </div>
      </header>

      <main className={`editor-canvas mx-auto w-full max-w-3xl px-4 py-6 pb-20${templateId !== 'blank' ? ` snaptav-template snaptav-template-${templateId}` : ''}`}>
        {saveState === 'conflict' && (
          <div role="alert" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950">
            <p className="font-medium text-amber-900 dark:text-amber-200">This publication was changed in another tab or device.</p>
            <p className="mt-1 text-sm text-amber-800 dark:text-amber-300">
              Your unsaved edits here have not overwritten it. Reload to get the latest version — edits made here since the conflict will be lost.
            </p>
            <button type="button" onClick={() => void load()} className={`${primaryBtn} mt-3`}>Reload latest version</button>
          </div>
        )}

        {isPublished && publicUrl && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-900 dark:bg-teal-950">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-teal-900 dark:text-teal-100">
                Live{pub.expiresAt ? ` until ${formatDate(pub.expiresAt)}` : ' permanently'}
              </p>
              <p className="break-all text-sm text-teal-800 dark:text-teal-200">{publicUrl}</p>
            </div>
            <button type="button" onClick={() => void copyText(publicUrl)} className={ghostBtn}>{copied ? '✓ Copied' : 'Copy link'}</button>
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className={ghostBtn}>View</a>
            <button type="button" onClick={() => void revoke()} className={dangerBtn}>Revoke</button>
          </div>
        )}
        {pub.status === 'revoked' && (
          <p className="mb-4 rounded-2xl bg-neutral-100 px-4 py-3 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
            This link was revoked, so the page is offline. Edits cannot be saved until you publish again —
            publishing makes it live with a fresh lifespan and saves your edits.
          </p>
        )}
        {pub.status === 'expired' && (
          <p className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
            This link has expired and the page is offline. Your content is safe — publish again to bring it back with a fresh lifespan.
          </p>
        )}

        <div>
          <label htmlFor="pub-title" className={labelCls}>Title</label>
          <input
            id="pub-title"
            value={title}
            onChange={(e) => { setTitle(e.target.value); markDirty(); }}
            placeholder="Give your page a title"
            maxLength={300}
            className={`${inputCls} text-lg font-semibold`}
          />
        </div>
        <div className="mt-3">
          <label htmlFor="pub-description" className={labelCls}>
            Description <span className="font-normal text-neutral-500">(optional)</span>
          </label>
          <textarea
            id="pub-description"
            value={description}
            onChange={(e) => { setDescription(e.target.value); markDirty(); }}
            placeholder="A short line under the title"
            maxLength={2000}
            rows={2}
            className={inputCls}
          />
        </div>

        <div className="mt-8 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-900 dark:bg-teal-950">
            <div>
              <p className="font-semibold text-teal-950 dark:text-teal-100">
                {templateId === 'blank'
                  ? 'Start from a template'
                  : `Template: ${PAGE_TEMPLATES.find((t) => t.id === templateId)?.name ?? templateId}`}
              </p>
              <p className="text-sm text-teal-800 dark:text-teal-200">CVs, articles, portfolios and invitations. All sample content is editable.</p>
            </div>
            <button ref={templatesBtnRef} type="button" onClick={() => setTemplatesOpen(true)} className={ghostBtn}>Browse templates</button>
          </div>
          {blocks.map((block, index) => {
            const meta = BLOCK_META.find((m) => m.type === block.type);
            const smallBtn =
              'inline-flex min-h-10 items-center rounded-full px-3 text-sm font-medium text-neutral-600 hover:bg-neutral-100 disabled:opacity-40 dark:text-neutral-300 dark:hover:bg-neutral-800';
            return (
              <section
                key={block.id}
                aria-label={`${meta?.label ?? block.type} block ${index + 1} of ${blocks.length}`}
                onDragOver={(e) => { e.preventDefault(); onDragOverBlock(block.id); }}
                onDrop={(e) => { e.preventDefault(); setDragId(null); markDirty(); }}
                className={`rounded-2xl border bg-white p-4 dark:bg-neutral-900 ${dragId === block.id ? 'border-teal-500 opacity-70' : 'border-neutral-200 dark:border-neutral-800'}`}
              >
                <div className="mb-3 flex flex-wrap items-center gap-1">
                  <span
                    draggable
                    role="button"
                    tabIndex={0}
                    aria-label={`Drag to reorder ${meta?.label} block`}
                    title="Drag to reorder"
                    onDragStart={(e) => { setDragId(block.id); e.dataTransfer.effectAllowed = 'move'; }}
                    onDragEnd={() => { setDragId(null); markDirty(); }}
                    className="inline-flex min-h-10 min-w-10 cursor-grab items-center justify-center rounded-full text-lg text-neutral-400 active:cursor-grabbing"
                  >
                    ⠿
                  </span>
                  <span className="mr-1 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
                    <span aria-hidden="true">{meta?.icon}</span> {meta?.label}
                  </span>
                  <div className="ml-auto flex flex-wrap gap-1">
                    <button type="button" onClick={() => moveBlock(index, -1)} disabled={index === 0} aria-label="Move block up" className={smallBtn}>↑ Up</button>
                    <button type="button" onClick={() => moveBlock(index, 1)} disabled={index === blocks.length - 1} aria-label="Move block down" className={smallBtn}>↓ Down</button>
                    <button type="button" onClick={() => duplicateBlock(index)} aria-label="Duplicate block" className={smallBtn}>Duplicate</button>
                    <button type="button" onClick={() => deleteBlock(index)} aria-label="Delete block" className={`${smallBtn} text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950`}>Delete</button>
                  </div>
                </div>

                {block.type === 'text' && (
                  <TextEditor
                    key={block.id}
                    content={block.content as TextContent}
                    onChange={(c) => updateBlockContent(block.id, c)}
                  />
                )}
                {block.type === 'image' && (
                  <ImageBlockEditor
                    blockId={block.id}
                    content={block.content as ImageContent}
                    onChange={(c) => updateBlockContent(block.id, c)}
                    reportPending={reportPending}
                  />
                )}
                {block.type === 'audio' && (
                  <AudioBlockEditor
                    blockId={block.id}
                    content={block.content as AudioContent}
                    onChange={(c) => updateBlockContent(block.id, c)}
                    reportPending={reportPending}
                  />
                )}
                {block.type === 'video' && (
                  <VideoBlockEditor
                    blockId={block.id}
                    content={block.content as VideoContent}
                    onChange={(c) => updateBlockContent(block.id, c)}
                    reportPending={reportPending}
                  />
                )}
              </section>
            );
          })}
        </div>

        {blocks.length === 0 ? (
          <div className="mt-8">
            {!chooserOpen ? (
              <button
                type="button"
                onClick={() => setChooserOpen(true)}
                aria-expanded={chooserOpen}
                className="flex min-h-44 w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-neutral-300 bg-white px-6 py-10 text-center hover:border-teal-600 dark:border-neutral-700 dark:bg-neutral-900 dark:hover:border-teal-400"
              >
                <span aria-hidden="true" className="text-4xl text-teal-700 dark:text-teal-400">+</span>
                <span className="mt-2 text-lg font-semibold text-neutral-900 dark:text-white">Add content</span>
                <span className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">Text, images, audio or video — mix as many blocks as you like.</span>
              </button>
            ) : (
              chooser
            )}
          </div>
        ) : (
          <div className="mt-6">
            {!chooserOpen ? (
              <button type="button" onClick={() => setChooserOpen(true)} aria-expanded={chooserOpen} className={`${ghostBtn} w-full border-dashed`}>
                + Add another block
              </button>
            ) : (
              <>
                {chooser}
                <button type="button" onClick={() => setChooserOpen(false)} className={`${ghostBtn} mt-3 w-full`}>
                  Cancel
                </button>
              </>
            )}
          </div>
        )}

        {pendingKeys.size > 0 && (
          <p role="status" className="mt-4 text-center text-sm text-neutral-500 dark:text-neutral-400">
            Upload in progress — publishing unlocks when it finishes.
          </p>
        )}
      </main>

      {templatesOpen && (
        <div ref={templatesDialogRef} role="dialog" aria-modal="true" aria-labelledby="templates-heading" className="fixed inset-0 z-40 overflow-y-auto bg-neutral-50 dark:bg-neutral-950">
          <div className="sticky top-0 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
            <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <h2 id="templates-heading" className="font-semibold text-neutral-900 dark:text-white">Choose a starting design</h2>
                <p className="text-sm text-neutral-500 dark:text-neutral-400">These are editable starting points, not locked layouts.</p>
              </div>
              <button ref={templatesCloseRef} type="button" onClick={() => setTemplatesOpen(false)} className={ghostBtn}>Close</button>
            </div>
          </div>
          <div className="mx-auto w-full max-w-3xl px-4 py-6">
            {isLivePublished && (
              <p role="alert" className="mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                This page is live. Applying a template here would replace your published page with sample
                content, so it is disabled — revoke the link first, or start a new publication from a
                template. Removing template styling below is still safe and does not change your content.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <article className={`rounded-2xl border bg-white p-5 dark:bg-neutral-900 ${templateId === 'blank' ? 'border-teal-600 ring-2 ring-teal-600/40 dark:border-teal-400' : 'border-neutral-200 dark:border-neutral-800'}`}>
                <div className="text-3xl" aria-hidden="true">⬜</div>
                <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">None</p>
                <h3 className="mt-1 text-lg font-semibold text-neutral-900 dark:text-white">Blank</h3>
                <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                  No template styling. Choosing this keeps all your current content exactly as it is.
                </p>
                <button
                  type="button"
                  aria-pressed={templateId === 'blank'}
                  onClick={() => applyTemplate('blank')}
                  className={primaryBtn + ' mt-4 w-full'}
                >
                  {templateId === 'blank' ? '✓ Current design' : 'Remove template styling'}
                </button>
              </article>
              {PAGE_TEMPLATES.map((template) => {
                const selected = templateId === template.id;
                return (
                  <article
                    key={template.id}
                    className={`rounded-2xl border bg-white p-5 dark:bg-neutral-900 ${selected ? 'border-teal-600 ring-2 ring-teal-600/40 dark:border-teal-400' : 'border-neutral-200 dark:border-neutral-800'}`}
                  >
                    <div className="text-3xl" aria-hidden="true">{template.icon}</div>
                    <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">{template.category}</p>
                    <h3 className="mt-1 text-lg font-semibold text-neutral-900 dark:text-white">{template.name}</h3>
                    <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">{template.description}</p>
                    <button
                      type="button"
                      aria-pressed={selected}
                      disabled={isLivePublished}
                      onClick={() => applyTemplate(template.id)}
                      className={primaryBtn + ' mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50'}
                    >
                      {selected ? '✓ Current template — reapply' : 'Use this template'}
                    </button>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {previewOpen && (
        <div role="dialog" aria-modal="true" aria-label="Preview" className="fixed inset-0 z-40 overflow-y-auto bg-neutral-50 dark:bg-neutral-950">
          <div className="sticky top-0 border-b border-neutral-200 bg-white/95 backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
            <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 px-4 py-3">
              <span className="font-semibold text-neutral-900 dark:text-white">Preview</span>
              <span className="text-sm text-neutral-500 dark:text-neutral-400">How recipients will see it (empty blocks show placeholders here only)</span>
              <div className="ml-auto flex items-center gap-2">
                <ThemeControl compact />
                <button type="button" onClick={() => setPreviewOpen(false)} className={primaryBtn}>Back to editing</button>
              </div>
            </div>
          </div>
          <div className="mx-auto w-full max-w-3xl px-4 py-8 pb-16">
            <PublicationRenderer
              title={title}
              description={description}
              blocks={blocks}
              zipUrlFor={zipUrlFor}
              showEmpty
              templateId={templateId}
            />
          </div>
        </div>
      )}

      {publishOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-heading"
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
          onClick={() => !publishing && setPublishOpen(false)}
        >
          <div
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 dark:bg-neutral-900 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            {publishedUrl ? (
              <div className="text-center">
                <div aria-hidden="true" className="text-5xl">🎉</div>
                <h2 id="publish-heading" className="mt-3 text-2xl font-bold text-neutral-900 dark:text-white">Your page is live</h2>
                <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                  {lifespan === 'permanent'
                    ? 'This link stays live until you revoke or delete it.'
                    : `This link stays live for ${LIFESPANS.find((l) => l.value === lifespan)?.label.toLowerCase()}.`}
                </p>
                <p className="mt-4 break-all rounded-xl bg-neutral-100 px-4 py-3 font-medium text-teal-800 dark:bg-neutral-800 dark:text-teal-200">
                  {publishedUrl}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <button type="button" onClick={() => void copyText(publishedUrl)} className={primaryBtn}>
                    {copied ? '✓ Link copied' : 'Copy link'}
                  </button>
                  {'share' in navigator && (
                    <button type="button" onClick={() => void share(publishedUrl)} className={ghostBtn}>Share…</button>
                  )}
                  <a href={publishedUrl} target="_blank" rel="noopener noreferrer" className={ghostBtn}>View page</a>
                  <button type="button" onClick={() => setPublishOpen(false)} className={ghostBtn}>Keep editing</button>
                </div>
              </div>
            ) : (
              <>
                <h2 id="publish-heading" className="text-2xl font-bold text-neutral-900 dark:text-white">Publish this page</h2>
                <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                  Anyone with the link can open it — no account needed. Choose how long it stays live.
                </p>
                {publishError && <p role="alert" className={`${errorBox} mt-4`}>{publishError}</p>}
                {pendingKeys.size > 0 && (
                  <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                    An upload is still in progress or failed. Finish or remove it before publishing.
                  </p>
                )}
                <fieldset className="mt-5">
                  <legend className={labelCls}>Link lifespan</legend>
                  <div className="space-y-2">
                    {LIFESPANS.map((option) => (
                      <label
                        key={option.value}
                        className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-2 ${
                          lifespan === option.value
                            ? 'border-teal-600 bg-teal-50 dark:border-teal-400 dark:bg-teal-950'
                            : 'border-neutral-300 dark:border-neutral-700'
                        }`}
                      >
                        <input
                          type="radio"
                          name="lifespan"
                          value={option.value}
                          checked={lifespan === option.value}
                          onChange={() => setLifespan(option.value)}
                          className="h-5 w-5 accent-teal-700"
                        />
                        <span className="font-medium text-neutral-900 dark:text-white">{option.label}</span>
                        {option.hint && <span className="text-sm text-neutral-500 dark:text-neutral-400">{option.hint}</span>}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void publish()}
                    disabled={publishing || pendingKeys.size > 0}
                    className={`${primaryBtn} flex-1`}
                  >
                    {publishing ? 'Publishing…' : 'Publish & get link'}
                  </button>
                  <button type="button" onClick={() => setPublishOpen(false)} disabled={publishing} className={ghostBtn}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
