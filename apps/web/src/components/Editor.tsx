import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { EditorContent, useEditor, useEditorState, type Editor as TiptapEditor } from '@tiptap/react'
import { Bold, Download, FileUp, Heading2, Italic, List, ListOrdered, Quote, Redo2, Save, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { extensions, textMap } from '../lib/doc'
import { exportDocument, importFile, MAX_CHARS } from '../lib/files'
import { useStore } from '../lib/store'
import { countWords } from '../lib/text'
import { Button, Notice } from './ui'

export interface Mark {
  id: string
  start: number
  end: number
  className: string
}

const key = new PluginKey<DecorationSet>('verity-highlights')

const Highlights = Extension.create({
  name: 'verityHighlights',
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, previous) {
          const marks = tr.getMeta(key) as Mark[] | undefined
          if (!marks) return previous.map(tr.mapping, tr.doc)
          const map = textMap(tr.doc)
          return DecorationSet.create(
            tr.doc,
            marks
              .filter((m) => m.end > m.start && m.end <= map.text.length)
              .map((m) =>
                Decoration.inline(map.position(m.start), map.position(m.end, true), {
                  class: `hl ${m.className}`,
                  'data-mark': m.id,
                }),
              ),
          )
        },
      },
      props: {
        decorations(state) {
          return key.getState(state)
        },
      },
    }),
  ],
})

export function Editor({
  marks,
  onMarkClick,
  focus,
  onReady,
}: {
  marks: Mark[]
  onMarkClick?: (id: string) => void
  focus?: string
  onReady?: (editor: TiptapEditor) => void
}) {
  const store = useStore()
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const clickRef = useRef(onMarkClick)
  clickRef.current = onMarkClick

  const editor = useEditor({
    extensions: [...extensions, Highlights],
    content: store.html,
    editorProps: {
      attributes: { class: 'prose-doc', 'aria-label': 'Document editor', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'false' },
      handleClick(_view, _pos, event) {
        const id = (event.target as HTMLElement).closest?.('[data-mark]')?.getAttribute('data-mark')
        if (id) clickRef.current?.(id)
        return false
      },
    },
    onUpdate: ({ editor }) => store.setHtml(editor.isEmpty ? '' : editor.getHTML()),
  })

  const state = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor && {
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        heading: editor.isActive('heading', { level: 2 }),
        bullet: editor.isActive('bulletList'),
        ordered: editor.isActive('orderedList'),
        quote: editor.isActive('blockquote'),
        undo: editor.can().undo(),
        redo: editor.can().redo(),
      },
  })

  useEffect(() => {
    if (editor) onReady?.(editor)
  }, [editor, onReady])

  // Only react to replacements made after this editor opened; it already starts from store.html.
  const applied = useRef(store.revision)
  useEffect(() => {
    if (!editor || editor.isDestroyed || applied.current === store.revision) return
    applied.current = store.revision
    editor.commands.setContent(store.html, { emitUpdate: false })
  }, [store.revision]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const all = marks.map((m) => (m.id === focus ? { ...m, className: `${m.className} hl-active` } : m))
    editor.view.dispatch(editor.state.tr.setMeta(key, all))
    if (focus) editor.view.dom.querySelector(`[data-mark="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [editor, marks, focus, store.revision])

  async function open(file: File | undefined) {
    if (!file) return
    setError('')
    try {
      store.replaceHtml(await importFile(file))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.')
    }
  }

  const chars = store.text.length
  const words = countWords(store.text)
  const tools = editor
    ? ([
        ['Undo', Undo2, false, () => editor.chain().focus().undo().run(), !state?.undo],
        ['Redo', Redo2, false, () => editor.chain().focus().redo().run(), !state?.redo],
        ['Bold', Bold, state?.bold, () => editor.chain().focus().toggleBold().run()],
        ['Italic', Italic, state?.italic, () => editor.chain().focus().toggleItalic().run()],
        ['Heading', Heading2, state?.heading, () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
        ['Bullet list', List, state?.bullet, () => editor.chain().focus().toggleBulletList().run()],
        ['Numbered list', ListOrdered, state?.ordered, () => editor.chain().focus().toggleOrderedList().run()],
        ['Quotation block', Quote, state?.quote, () => editor.chain().focus().toggleBlockquote().run()],
      ] as const)
    : []

  return (
    <div className="rounded-xl border border-line bg-surface shadow-sm">
      <div className="no-print flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5" role="toolbar" aria-label="Formatting">
        {tools.map(([label, Icon, active, run, disabled]) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={label}
            aria-pressed={active}
            disabled={disabled}
            onClick={run}
            className={`rounded-md p-2 disabled:opacity-35 ${active ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-sunken hover:text-ink'}`}
          >
            <Icon className="size-4" aria-hidden />
          </button>
        ))}
        <span className="grow" />
        <input ref={input} type="file" accept=".docx,.pdf,.txt,.md" className="sr-only" data-testid="file-input"
          aria-label="Choose a document to open" tabIndex={-1} onChange={(e) => { void open(e.target.files?.[0]); e.target.value = '' }} />
        <Button variant="ghost" onClick={() => input.current?.click()}>
          <FileUp className="size-4" aria-hidden /> Open
        </Button>
        <Button variant="ghost" onClick={store.saveSnapshot} disabled={!words}>
          <Save className="size-4" aria-hidden /> Save version
        </Button>
        <label className="flex items-center gap-1 text-sm text-muted">
          <Download className="size-4" aria-hidden />
          <span className="sr-only">Export</span>
          <select
            aria-label="Export document"
            value=""
            disabled={!words}
            onChange={(e) => {
              const format = e.target.value
              if (format === 'print') window.print()
              else if (format) void exportDocument(store.html, format as 'txt', store.text.split('\n')[0])
            }}
            className="rounded-md border border-line bg-surface py-1.5 pl-1 text-sm"
          >
            <option value="">Export</option>
            <option value="docx">Word (.docx)</option>
            <option value="txt">Plain text</option>
            <option value="html">HTML</option>
            <option value="print">Print / PDF</option>
          </select>
        </label>
      </div>
      {error && <div className="p-3"><Notice tone="bad">{error}</Notice></div>}
      <div className="px-5 py-5 sm:px-10 sm:py-8">
        <EditorContent editor={editor} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-muted" data-testid="counts">
        <span>{words} words</span>
        <span>{chars} characters</span>
        <span>{words ? Math.max(1, Math.round(words / 230)) : 0} min read</span>
        <span className="grow" />
        {chars > MAX_CHARS ? (
          <span className="font-semibold text-bad">Over the {MAX_CHARS.toLocaleString()} character analysis limit</span>
        ) : (
          <span>{store.settings.autosave ? 'Saved in this browser only' : 'Autosave is off'}</span>
        )}
      </div>
    </div>
  )
}
