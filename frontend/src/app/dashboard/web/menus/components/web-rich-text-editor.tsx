'use client';

import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Bold, Heading2, Heading3, Italic, List, ListOrdered, Minus } from 'lucide-react';

/**
 * Editor con formato para la descripción de un menú: títulos, negrita,
 * cursiva, listas y separador; lo mismo que la web publica tras sanearlo.
 * El contenido inicial solo se lee al montar: para cambiarlo desde fuera
 * (p. ej. una traducción propuesta) se monta de nuevo con otra `key`.
 */
export function WebRichTextEditor({
  initialHtml,
  onChange,
  label,
  lang,
}: {
  initialHtml: string;
  onChange: (html: string) => void;
  label: string;
  lang?: string;
}) {
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, link: false, code: false, codeBlock: false })],
    content: initialHtml,
    immediatelyRender: false,
    editorProps: { attributes: { 'aria-label': label, ...(lang ? { lang } : {}), class: 'min-h-[160px] px-3 py-2 outline-none' } },
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });

  return (
    <div className="overflow-hidden rounded-lg [&_.ProseMirror_h2]:mt-3 [&_.ProseMirror_h2]:text-lg [&_.ProseMirror_h2]:font-semibold [&_.ProseMirror_h3]:mt-2 [&_.ProseMirror_h3]:font-semibold [&_.ProseMirror_hr]:my-3 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:pl-6 [&_.ProseMirror_p]:my-1 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:pl-6 border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] focus-within:border-[var(--primary)]">
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
    }),
  });
  const buttons = [
    { key: 'h2', label: 'Título', Icon: Heading2, run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { key: 'h3', label: 'Subtítulo', Icon: Heading3, run: () => editor.chain().focus().toggleHeading({ level: 3 }).run() },
    { key: 'bold', label: 'Negrita', Icon: Bold, run: () => editor.chain().focus().toggleBold().run() },
    { key: 'italic', label: 'Cursiva', Icon: Italic, run: () => editor.chain().focus().toggleItalic().run() },
    { key: 'bullet', label: 'Lista', Icon: List, run: () => editor.chain().focus().toggleBulletList().run() },
    { key: 'ordered', label: 'Lista numerada', Icon: ListOrdered, run: () => editor.chain().focus().toggleOrderedList().run() },
    { key: 'hr', label: 'Separador', Icon: Minus, run: () => editor.chain().focus().setHorizontalRule().run() },
  ] as const;
  return (
    <div role="toolbar" aria-label="Formato" className="flex flex-wrap gap-1 border-b border-[var(--outline-variant)] p-1">
      {buttons.map(({ key, label, Icon, run }) => {
        const active = key in state && state[key as keyof typeof state];
        return (
          <button
            key={key}
            type="button"
            onClick={run}
            aria-label={label}
            title={label}
            aria-pressed={key === 'hr' ? undefined : active}
            className={`flex h-10 w-10 items-center justify-center rounded-md ${
              active ? 'bg-[var(--secondary-container)] text-[var(--on-secondary-container)]' : 'hover:bg-[var(--surface-container-high)]'
            }`}
          >
            <Icon className="h-4 w-4" strokeWidth={1.5} />
          </button>
        );
      })}
    </div>
  );
}
