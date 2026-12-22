/** Bridge between the rich-text document and the plain text the engines analyse. */
import { Editor } from '@tiptap/core'
import { TableKit } from '@tiptap/extension-table'
import type { Node as PMNode } from '@tiptap/pm/model'
import StarterKit from '@tiptap/starter-kit'
import type { Edit } from './text'

export const extensions = [StarterKit.configure({ link: { openOnClick: false } }), TableKit]

export interface TextMap {
  text: string
  /** plain-text offset -> ProseMirror position */
  position: (offset: number, end?: boolean) => number
}

export function textMap(doc: PMNode): TextMap {
  let text = ''
  const runs: { from: number; to: number; pos: number }[] = []
  let blocks = 0
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      if (blocks++) text += '\n\n'
      // an empty block still needs an address
      runs.push({ from: text.length, to: text.length, pos: pos + 1 })
    } else if (node.isText) {
      runs.push({ from: text.length, to: text.length + node.text!.length, pos })
      text += node.text
    } else if (node.type.name === 'hardBreak') {
      text += '\n'
    }
    return true
  })
  return {
    text,
    position(offset, end = false) {
      // at a run boundary, a range start belongs to the next run and a range end to the previous one
      const run =
        runs.find((r) => (end ? offset > r.from && offset <= r.to : offset >= r.from && offset < r.to)) ??
        [...runs].reverse().find((r) => r.from <= offset) ??
        runs[0]
      return run ? run.pos + Math.min(offset - run.from, run.to - run.from) : 0
    },
  }
}

/** Apply edits (offsets into textMap(doc).text) from last to first, keeping formatting. */
export function applyToEditor(editor: Editor, edits: Pick<Edit, 'start' | 'end' | 'replacement'>[]) {
  const map = textMap(editor.state.doc)
  const tr = editor.state.tr
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    const from = map.position(edit.start)
    const to = edit.end > edit.start ? map.position(edit.end, true) : from
    tr.insertText(edit.replacement, from, to)
  }
  editor.view.dispatch(tr)
}

export function withHeadlessEditor<T>(html: string, use: (editor: Editor) => T): T {
  const editor = new Editor({ element: document.createElement('div'), extensions, content: html })
  try {
    return use(editor)
  } finally {
    editor.destroy()
  }
}

export const htmlToText = (html: string) => withHeadlessEditor(html, (e) => textMap(e.state.doc).text)

export const applyToHtml = (html: string, edits: Pick<Edit, 'start' | 'end' | 'replacement'>[]) =>
  withHeadlessEditor(html, (e) => {
    applyToEditor(e, edits)
    return e.getHTML()
  })

export const textToHtml = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`)
    .join('')
