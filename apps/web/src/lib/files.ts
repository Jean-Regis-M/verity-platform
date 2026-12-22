/** Import and export. Files are parsed in the browser and never uploaded. */
import { textToHtml, withHeadlessEditor } from './doc'

export const MAX_FILE = 5 * 1024 * 1024
export const MAX_CHARS = 40_000

export async function importFile(file: File): Promise<string> {
  if (file.size > MAX_FILE) throw new Error('Files are limited to 5 MB.')
  const name = file.name.toLowerCase()
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.convertToHtml(
      { arrayBuffer: await file.arrayBuffer() },
      { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) },
    )
    return value
  }
  if (name.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist')
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    const task = pdfjs.getDocument({ data: await file.arrayBuffer() })
    const pdf = await task.promise
    let text = ''
    for (let i = 1; i <= Math.min(pdf.numPages, 100) && text.length < MAX_CHARS; i++) {
      const content = await (await pdf.getPage(i)).getTextContent()
      text += content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join('') + '\n\n'
    }
    await task.destroy()
    // join lines that were only wrapped for layout
    return textToHtml(text.replace(/-\n(?=[a-z])/g, '').replace(/([^.!?:\n])\n(?!\n)/g, '$1 ').trim())
  }
  if (name.endsWith('.txt') || name.endsWith('.md')) return textToHtml(await file.text())
  throw new Error('Supported files: .docx, .pdf, .txt and .md')
}

function save(blob: Blob, filename: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export async function exportDocument(html: string, format: 'txt' | 'html' | 'docx', title: string) {
  const name = (title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'verity-document').slice(0, 60)
  if (format === 'html') {
    const clean = withHeadlessEditor(html, (e) => e.getHTML())
    return save(new Blob([`<!doctype html><meta charset="utf-8"><title>${name}</title>${clean}`], { type: 'text/html' }), `${name}.html`)
  }
  if (format === 'txt') {
    const text = withHeadlessEditor(html, (e) => e.getText({ blockSeparator: '\n\n' }))
    return save(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${name}.txt`)
  }
  const docx = await import('docx')
  const root = new DOMParser().parseFromString(withHeadlessEditor(html, (e) => e.getHTML()), 'text/html').body
  type Run = InstanceType<typeof docx.TextRun>
  const runs = (node: Node, style: { bold?: boolean; italics?: boolean; underline?: object; strike?: boolean } = {}): Run[] => {
    if (node.nodeType === Node.TEXT_NODE) return [new docx.TextRun({ text: node.textContent ?? '', ...style })]
    const tag = (node as Element).tagName
    if (tag === 'BR') return [new docx.TextRun({ break: 1 })]
    const next = {
      ...style,
      ...(tag === 'STRONG' && { bold: true }),
      ...(tag === 'EM' && { italics: true }),
      ...(tag === 'U' && { underline: {} }),
      ...(tag === 'S' && { strike: true }),
    }
    return [...node.childNodes].flatMap((child) => runs(child, next))
  }
  const headings = [docx.HeadingLevel.HEADING_1, docx.HeadingLevel.HEADING_2, docx.HeadingLevel.HEADING_3]
  type Block = InstanceType<typeof docx.Paragraph> | InstanceType<typeof docx.Table>
  const blocks = (element: Element, bullet?: number): Block[] => {
    const tag = element.tagName
    if (/^H[1-6]$/.test(tag)) return [new docx.Paragraph({ heading: headings[Math.min(+tag[1], 3) - 1], children: runs(element) })]
    if (tag === 'UL' || tag === 'OL')
      return [...element.children].flatMap((li) => [...li.children].flatMap((c) => blocks(c, c.tagName === 'P' ? (bullet ?? 0) : (bullet ?? 0) + 1)))
    if (tag === 'TABLE') {
      const rows = [...element.querySelectorAll('tr')].map(
        (tr) =>
          new docx.TableRow({
            children: [...tr.children].map((cell) => new docx.TableCell({ children: [...cell.children].flatMap((c) => blocks(c)) })),
          }),
      )
      return [new docx.Table({ rows, width: { size: 100, type: docx.WidthType.PERCENTAGE } })]
    }
    if (tag === 'BLOCKQUOTE') return [...element.children].flatMap((c) => blocks(c))
    return [new docx.Paragraph({ children: runs(element), ...(bullet !== undefined && { bullet: { level: bullet } }) })]
  }
  const document_ = new docx.Document({ sections: [{ children: [...root.children].flatMap((c) => blocks(c)) }] })
  save(await docx.Packer.toBlob(document_), `${name}.docx`)
}
