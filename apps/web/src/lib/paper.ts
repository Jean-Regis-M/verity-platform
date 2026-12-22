/** Turn a document (PDF, Word, text, Markdown, LaTeX or a LaTeX ZIP) into sections and paragraphs. All in the browser. */
import { stripFurniture } from './noise'
import { paragraphs as latexParagraphs, parseBib, parseLatex, type Latex } from './latex'
import { countWords } from './text'

export const MAX_UPLOAD = 20 * 1024 * 1024
const MAX_ENTRIES = 500
const MAX_UNPACKED = 25 * 1024 * 1024

export interface Block {
  id: string
  section: number
  text: string
  /** "page 3" or "main.tex line 12" */
  where: string
}
export interface PaperSection {
  title: string
  level: number
}
export interface Paper {
  name: string
  format: string
  sections: PaperSection[]
  blocks: Block[]
  words: number
  latex?: {
    files: { name: string; doc: Latex }[]
    bib: ReturnType<typeof parseBib>
  }
  notes: string[]
}

const KNOWN_HEADING = /^(?:\d+(?:\.\d+)*\.?\s+|[IVX]+\.\s+)?(abstract|keywords|introduction|background|literature review|related work|research questions|hypotheses|methodology|methods?|materials and methods|experimental setup|experiments?|datasets?|results(?: and discussion)?|discussion|limitations|conclusions?|future work|acknowledge?ments|funding|ethics(?: statement)?|data availability|code availability|references|bibliography|appendix(?:\s+[A-Z])?)\s*:?$/i
const NUMBERED_HEADING = /^(\d+(?:\.\d+){0,2})\.?\s+[A-Z][^.!?]{2,80}$/

/** Lettered appendix headings in capitals, such as "A ADDITIONAL RESULTS" or "B.1 PROMPTS". */
const APPENDIX_HEADING = /^[A-H](?:\.\d)?\.?\s+[A-Z][A-Z0-9][A-Z0-9 ,:()\-–&]{3,70}$/

function headingOf(line: string): PaperSection | null {
  const markdown = /^(#{1,4})\s+(.+)$/.exec(line)
  if (markdown) return { title: markdown[2], level: markdown[1].length }
  if (KNOWN_HEADING.test(line)) return { title: line.replace(/:$/, ''), level: 1 }
  if (APPENDIX_HEADING.test(line)) return { title: line, level: /^[A-H]\.\d/.test(line) ? 2 : 1 }
  const numbered = NUMBERED_HEADING.exec(line)
  return numbered ? { title: line, level: numbered[1].split('.').length } : null
}

/** `pages` holds one string per page; a plain text file is a single unnumbered page. */
export function structure(name: string, format: string, pages: string[]): Paper {
  const sections: PaperSection[] = [{ title: 'Opening', level: 1 }]
  const blocks: Block[] = []
  const hyphenated = new Set((pages.join('\n').match(/\p{L}+-\p{L}+/gu) ?? []).map((w) => w.toLowerCase()))
  let buffer: string[] = []
  let where = ''
  const flush = () => {
    // a word split at a line end keeps its hyphen if the document writes it with one elsewhere
    const text = buffer
      .join(' ')
      .replace(/(\p{L}*\p{Ll})- (\p{Ll}+)/gu, (_, a: string, b: string) => (hyphenated.has(`${a}-${b}`.toLowerCase()) ? `${a}-${b}` : a + b))
      .trim()
    if (text) blocks.push({ id: `p${blocks.length + 1}`, section: sections.length - 1, text, where })
    buffer = []
  }
  pages.forEach((page, p) => {
    let lineNumber = 0
    for (const raw of page.split('\n')) {
      lineNumber++
      const line = raw.trim()
      if (!line) {
        flush()
        continue
      }
      const heading = headingOf(line)
      if (heading) {
        flush()
        sections.push(heading)
        continue
      }
      if (!buffer.length) where = pages.length > 1 || format === 'PDF' ? `page ${p + 1}` : `line ${lineNumber}`
      buffer.push(line)
      // PDF extraction rarely keeps blank lines: a short line ending a sentence closes the paragraph
      if (format === 'PDF' && /[.!?]["”)]?$/.test(line) && line.length < 60) flush()
      // entries of a reference list are one per line in text files
      if (/^\[\d+\]/.test(line) && format !== 'PDF') flush()
    }
    flush()
  })
  return finish({ name, format, sections, blocks, words: 0, notes: [] })
}

function finish(paper: Paper): Paper {
  // drop sections that ended up without text, keeping block references correct
  const used = [...new Set(paper.blocks.map((b) => b.section))].sort((a, b) => a - b)
  paper.blocks = paper.blocks.map((b) => ({ ...b, section: used.indexOf(b.section) }))
  paper.sections = used.map((i) => paper.sections[i])
  paper.words = paper.blocks.reduce((n, b) => n + countWords(b.text), 0)
  return paper
}

export function latexPaper(name: string, files: { name: string; source: string }[], bib = '', format = 'LaTeX'): Paper {
  const parsed = files.map((f) => ({ name: f.name, doc: parseLatex(f.source) }))
  const sections: PaperSection[] = [{ title: 'Opening', level: 1 }]
  const blocks: Block[] = []
  for (const { name: file, doc } of parsed) {
    const offset = sections.length
    sections.push(...doc.headings.map((h) => ({ title: h.title.replace(/\\[a-zA-Z]+|[{}$]/g, '').trim() || 'Untitled', level: h.level })))
    for (const p of latexParagraphs(doc))
      blocks.push({ id: `p${blocks.length + 1}`, section: p.heading < 0 ? offset - 1 : offset + p.heading, text: p.text, where: `${file} line ${p.line}` })
  }
  const notes = parsed.flatMap((f) => f.doc.problems.map((problem) => `${f.name}: ${problem}`))
  notes.push('LaTeX is checked for structure but not compiled. Maths, tables, figures and custom macros are left out of the prose analysis.')
  return finish({ name, format, sections, blocks, words: 0, latex: { files: parsed, bib: parseBib(bib) }, notes })
}

/** Follow \input and \include from the main file so that sections appear in reading order. */
function inReadingOrder(files: Map<string, string>): { name: string; source: string }[] {
  const tex = [...files.keys()].filter((n) => n.endsWith('.tex'))
  const main = tex.find((n) => files.get(n)!.includes('\\documentclass')) ?? tex[0]
  if (!main) throw new Error('The archive contains no .tex file.')
  const root = main.includes('/') ? main.slice(0, main.lastIndexOf('/') + 1) : ''
  const seen = new Set<string>()
  const out: { name: string; source: string }[] = []
  const visit = (name: string) => {
    if (seen.has(name) || !files.has(name)) return
    seen.add(name)
    out.push({ name, source: files.get(name)! })
    for (const child of parseLatex(files.get(name)!).inputs) visit(root + (child.endsWith('.tex') ? child : `${child}.tex`))
  }
  visit(main)
  tex.forEach(visit)
  return out
}

export async function readZip(data: ArrayBuffer): Promise<{ files: { name: string; source: string }[]; bib: string; all: Map<string, string> }> {
  const { default: JSZip } = await import('jszip')
  const zip = await JSZip.loadAsync(data).catch(unreadable('ZIP'))
  const entries = Object.values(zip.files).filter((f) => !f.dir)
  if (entries.length > MAX_ENTRIES) throw new Error(`The archive has more than ${MAX_ENTRIES} files.`)
  const text = new Map<string, string>()
  let total = 0
  for (const entry of entries) {
    if (entry.name.split('/').includes('..') || entry.name.startsWith('/')) throw new Error('The archive contains an unsafe file path.')
    if (!/\.(tex|bib|sty|cls|bbl)$/i.test(entry.name)) continue
    // the declared size is checked first so that a compression bomb is never expanded
    const declared = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0
    if (total + declared > MAX_UNPACKED) throw new Error('The archive unpacks to more than 25 MB of text.')
    const content = await entry.async('string')
    total += content.length
    if (total > MAX_UNPACKED) throw new Error('The archive unpacks to more than 25 MB of text.')
    text.set(entry.name, content)
  }
  const bib = [...text].filter(([n]) => n.endsWith('.bib')).map(([, s]) => s).join('\n')
  return { files: inReadingOrder(text), bib, all: text }
}

async function pdfPages(data: ArrayBuffer): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const task = pdfjs.getDocument({ data })
  const pdf = await task.promise
  const pages: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent()
    pages.push(content.items.map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : '')).join(''))
  }
  await task.destroy()
  return pages
}

async function docxText(data: ArrayBuffer): Promise<string> {
  const mammoth = await import('mammoth')
  const { value } = await mammoth.convertToHtml({ arrayBuffer: data }, { convertImage: mammoth.images.imgElement(async () => ({ src: '' })) })
  const body = new DOMParser().parseFromString(value, 'text/html').body
  return [...body.querySelectorAll('h1,h2,h3,h4,p,li,td')]
    .filter((el) => !el.querySelector('p,li'))
    .map((el) => (/^H\d$/.test(el.tagName) ? `${'#'.repeat(+el.tagName[1])} ` : '') + (el.textContent ?? ''))
    .join('\n\n')
}

const unreadable = (kind: string) => (): never => {
  throw new Error(`This ${kind} file could not be read. It may be damaged, incomplete or password protected. Try saving it again.`)
}

export async function readPaper(files: File[]): Promise<Paper> {
  const size = files.reduce((n, f) => n + f.size, 0)
  if (size > MAX_UPLOAD) throw new Error('Uploads are limited to 20 MB.')
  const main = files.find((f) => !/\.bib$/i.test(f.name))
  if (!main) throw new Error('Choose a document as well as the bibliography file.')
  const bib = (await Promise.all(files.filter((f) => /\.bib$/i.test(f.name)).map((f) => f.text()))).join('\n')
  const name = main.name
  const extension = name.toLowerCase().split('.').pop()
  // the content decides for PDF and ZIP containers, not the file name alone
  const magic = new TextDecoder().decode(await main.slice(0, 4).arrayBuffer())
  let paper: Paper
  if (magic === '%PDF') {
    const pages = await pdfPages(await main.arrayBuffer()).catch(unreadable('PDF'))
    const clean = stripFurniture(pages)
    paper = structure(name, 'PDF', clean.pages)
    if (clean.removed) paper.notes.push(`${clean.removed} repeated page headers, footers and page numbers were left out.`)
    if (paper.words < 20 * pages.length) paper.notes.push('Little text was found. Scanned pages are images and need OCR, which is not available here.')
  } else if (magic.startsWith('PK') && extension === 'zip') {
    const zip = await readZip(await main.arrayBuffer())
    paper = latexPaper(name, zip.files, [zip.bib, bib].join('\n'), 'LaTeX project (ZIP)')
  } else if (magic.startsWith('PK') && extension === 'docx') {
    paper = structure(name, 'Word', [await docxText(await main.arrayBuffer()).catch(unreadable('Word'))])
    paper.blocks.forEach((b) => (b.where = `paragraph ${b.id.slice(1)}`))
  } else if (extension === 'tex') {
    const tex = await Promise.all(files.filter((f) => /\.tex$/i.test(f.name)).map(async (f) => ({ name: f.name, source: await f.text() })))
    paper = latexPaper(name, tex, bib)
  } else if (extension === 'txt' || extension === 'md') {
    paper = structure(name, extension === 'md' ? 'Markdown' : 'Text', [await main.text()])
  } else throw new Error('Supported files: .pdf, .docx, .txt, .md, .tex, .bib and a .zip of a LaTeX project.')
  if (!paper.words) throw new Error('No readable text was found in this file.')
  return paper
}

/** Pasted text: LaTeX is recognised by its commands. */
export function readPasted(text: string): Paper {
  return /\\(documentclass|section|begin|chapter|subsection)\b/.test(text)
    ? latexPaper('pasted.tex', [{ name: 'pasted.tex', source: text }])
    : structure('Pasted text', 'Text', [text])
}

export interface Chunk {
  section: number
  text: string
  /** Where each block starts inside `text`. */
  spans: { id: string; start: number; end: number }[]
}

/** Group a section's paragraphs into pieces the server accepts, never cutting a paragraph unless it alone is too long. */
export function chunks(paper: Paper, limit = 38_000): Chunk[] {
  const out: Chunk[] = []
  let current: Chunk | undefined
  for (const block of paper.blocks) {
    for (let from = 0; from < block.text.length; from += limit) {
      const piece = block.text.slice(from, from + limit)
      if (!current || current.section !== block.section || current.text.length + piece.length + 2 > limit)
        out.push((current = { section: block.section, text: '', spans: [] }))
      if (current.text) current.text += '\n\n'
      current.spans.push({ id: block.id, start: current.text.length, end: current.text.length + piece.length })
      current.text += piece
    }
  }
  return out
}
