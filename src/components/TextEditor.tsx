import { useEffect, useRef } from 'react';
import type { TextContent } from '../types';
import { domToNodes, isSafeHref, nodesToHtml } from '../lib/text';

const toolBtn =
  'inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg px-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800';

export function TextEditor({
  content,
  onChange,
}: {
  content: TextContent;
  onChange: (content: TextContent) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const initialHtml = useRef<string | null>(null);
  if (initialHtml.current === null) initialHtml.current = nodesToHtml(content.nodes);

  useEffect(() => {
    // Set the initial document once; after that the DOM is the source of truth
    // while typing (re-rendering would lose the caret).
    if (ref.current && ref.current.innerHTML === '') {
      ref.current.innerHTML = initialHtml.current ?? '<p><br></p>';
    }
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* older browsers */ }
  }, []);

  const emit = () => {
    if (ref.current) onChange({ nodes: domToNodes(ref.current) });
  };

  const exec = (command: string, value?: string) => {
    ref.current?.focus();
    document.execCommand(command, false, value);
    emit();
  };

  const addLink = () => {
    const url = window.prompt('Link URL (https://, http:// or mailto:)');
    if (!url) return;
    if (!isSafeHref(url.trim())) {
      window.alert('Only http://, https:// and mailto: links are allowed.');
      return;
    }
    exec('createLink', url.trim());
  };

  const tools: { label: string; title: string; action: () => void }[] = [
    { label: 'H1', title: 'Heading 1', action: () => exec('formatBlock', 'h1') },
    { label: 'H2', title: 'Heading 2', action: () => exec('formatBlock', 'h2') },
    { label: 'H3', title: 'Heading 3', action: () => exec('formatBlock', 'h3') },
    { label: '¶', title: 'Paragraph', action: () => exec('formatBlock', 'p') },
    { label: 'B', title: 'Bold', action: () => exec('bold') },
    { label: 'I', title: 'Italic', action: () => exec('italic') },
    { label: 'U', title: 'Underline', action: () => exec('underline') },
    { label: '• List', title: 'Bullet list', action: () => exec('insertUnorderedList') },
    { label: '1. List', title: 'Numbered list', action: () => exec('insertOrderedList') },
    { label: '⇤', title: 'Align left', action: () => exec('justifyLeft') },
    { label: '↔', title: 'Align center', action: () => exec('justifyCenter') },
    { label: '⇥', title: 'Align right', action: () => exec('justifyRight') },
    { label: '❝ Quote', title: 'Blockquote', action: () => exec('formatBlock', 'blockquote') },
    { label: '🔗 Link', title: 'Add link', action: addLink },
  ];

  return (
    <div>
      <div role="toolbar" aria-label="Text formatting" className="mb-2 flex flex-wrap gap-0.5 rounded-xl bg-neutral-50 p-1 dark:bg-neutral-800/60">
        {tools.map((t) => (
          <button
            key={t.title}
            type="button"
            title={t.title}
            aria-label={t.title}
            // Keep the text selection while clicking toolbar buttons.
            onMouseDown={(e) => e.preventDefault()}
            onClick={t.action}
            className={`${toolBtn} ${t.label === 'B' ? 'font-bold' : ''} ${t.label === 'I' ? 'italic' : ''} ${t.label === 'U' ? 'underline' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Text block content"
        data-placeholder="Write something…"
        className="rich-editor rounded-xl border border-neutral-200 bg-white px-4 py-3 text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-50"
        onInput={emit}
        onBlur={emit}
        onPaste={(e) => {
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          document.execCommand('insertText', false, text);
          emit();
        }}
      />
    </div>
  );
}
