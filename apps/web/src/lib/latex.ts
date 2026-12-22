/**
 * LaTeX-aware processing. Every source character is either editable prose or protected syntax.
 * Rewrites are applied only inside editable prose, so maths, citations and commands stay byte-identical.
 * This is a scanner, not a TeX engine: macros are not expanded and nothing is compiled.
 */
import type { Edit } from './text'

const HEADING = /^(part|chapter|section|subsection|subsubsection|paragraph)$/
const LEVELS: Record<string, number> = { part: 0, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 }
/** Commands whose braced argument is running prose. Everything else is protected with its arguments. */
const PROSE_ARGUMENT = new Set(['textbf', 'textit', 'emph', 'underline', 'textsc', 'textsl', 'textrm', 'textsf', 'mbox', 'enquote'])
/** Environments whose content is prose. Any other environment is protected whole. */
const PROSE_ENVIRONMENT = new Set(['document', 'abstract', 'itemize', 'enumerate', 'description', 'quote', 'quotation', 'center', 'flushleft', 'flushright', 'keywords', 'acknowledgements', 'acknowledgments'])
const MATH_ENVIRONMENT = /^(equation|align|alignat|flalign|gather|multline|eqnarray|math|displaymath|cases|[bBpvV]?matrix|array|split)\*?$/

export interface Heading {
  title: string
  level: number
  /** Offset where the section starts. */
  start: number
}

export interface Latex {
  source: string
  editable: Uint8Array
  headings: Heading[]
  citeKeys: string[]
  labels: string[]
  refs: string[]
  bibKeys: string[]
  inputs: string[]
  equations: number
  problems: string[]
}

/** Index just past the group that starts at `at`, or -1 if it never closes. */
function closeOf(source: string, at: number, open: string, close: string): number {
  let depth = 0
  for (let i = at; i < source.length; i++) {
    if (source[i] === '\\') i++
    else if (source[i] === '%') while (i < source.length && source[i] !== '\n') i++
    else if (source[i] === open) depth++
    else if (source[i] === close && --depth === 0) return i + 1
  }
  return -1
}

function until(source: string, from: number, token: string): number {
  for (let i = from; i < source.length; i++) {
    if (source.startsWith(token, i)) return i + token.length
    if (source[i] === '\\') i++
  }
  return -1
}

const lineOf = (source: string, at: number) => source.slice(0, at).split('\n').length

export function parseLatex(source: string): Latex {
  const editable = new Uint8Array(source.length).fill(1)
  const out: Latex = { source, editable, headings: [], citeKeys: [], labels: [], refs: [], bibKeys: [], inputs: [], equations: 0, problems: [] }
  const protect = (from: number, to: number) => editable.fill(0, from, to)
  const unclosed = (what: string, at: number) => out.problems.push(`${what} opened on line ${lineOf(source, at)} is not closed.`)

  // cross-reference data is collected from the whole source, including inside protected environments
  const uncommented = source.replace(/(^|[^\\])%.*$/gm, '$1')
  for (const m of uncommented.matchAll(/\\[a-zA-Z]*cite[a-zA-Z]*\*?\s*(?:\[[^\]]*\]\s*){0,2}\{([^}]*)\}/g)) out.citeKeys.push(...m[1].split(',').map((k) => k.trim()).filter(Boolean))
  for (const m of uncommented.matchAll(/\\label\{([^}]*)\}/g)) out.labels.push(m[1])
  for (const m of uncommented.matchAll(/\\(?:eq|auto|c|C|page)?ref\*?\{([^}]*)\}/g)) out.refs.push(...m[1].split(',').map((k) => k.trim()))
  for (const m of uncommented.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]*)\}/g)) out.bibKeys.push(m[1])
  for (const m of uncommented.matchAll(/\\(?:input|include)\{([^}]*)\}/g)) out.inputs.push(m[1])

  const begin = source.indexOf('\\begin{document}')
  let i = 0
  if (begin >= 0) {
    protect(0, begin)
    const title = /\\title(?:\[[^\]]*\])?\{/.exec(source.slice(0, begin))
    if (title) {
      const open = title.index + title[0].length - 1
      const end = closeOf(source, open, '{', '}')
      if (end > 0) out.headings.push({ title: source.slice(open + 1, end - 1), level: 0, start: title.index })
    }
    i = begin
  }

  const braces: number[] = []
  const environments: { name: string; at: number }[] = []
  while (i < source.length) {
    const c = source[i]
    if (c === '%') {
      const end = source.indexOf('\n', i)
      const to = end < 0 ? source.length : end
      protect(i, to)
      i = to
    } else if (c === '$') {
      const token = source[i + 1] === '$' ? '$$' : '$'
      const end = until(source, i + token.length, token)
      if (end < 0) unclosed('Maths', i)
      if (token === '$$') out.equations++
      protect(i, end < 0 ? source.length : end)
      i = end < 0 ? source.length : end
    } else if (c === '{') {
      braces.push(i)
      protect(i, ++i)
    } else if (c === '}') {
      if (braces.pop() === undefined) out.problems.push(`Unmatched } on line ${lineOf(source, i)}.`)
      protect(i, ++i)
    } else if (c === '~' || c === '&' || c === '#' || c === '^' || c === '_') {
      protect(i, ++i)
    } else if (c !== '\\') {
      i++
    } else if (source[i + 1] === '(' || source[i + 1] === '[') {
      const end = until(source, i + 2, source[i + 1] === '(' ? '\\)' : '\\]')
      if (end < 0) unclosed('Maths', i)
      if (source[i + 1] === '[') out.equations++
      protect(i, end < 0 ? source.length : end)
      i = end < 0 ? source.length : end
    } else {
      const name = /^\\([a-zA-Z@]+)\*?/.exec(source.slice(i, i + 80))
      if (!name) {
        protect(i, (i += 2)) // control symbol such as \% or \\
        continue
      }
      const command = name[1]
      let end = i + name[0].length
      if (command === 'begin') {
        const env = /^\s*\{([^}]*)\}/.exec(source.slice(end))
        const kind = env?.[1] ?? ''
        end += env?.[0].length ?? 0
        if (PROSE_ENVIRONMENT.has(kind)) {
          environments.push({ name: kind, at: i })
          if (kind === 'abstract') out.headings.push({ title: 'Abstract', level: 1, start: i })
          while (source[end] === '[') end = Math.max(end + 1, closeOf(source, end, '[', ']'))
        } else {
          const close = source.indexOf(`\\end{${kind}}`, end)
          if (close < 0) unclosed(`Environment ${kind}`, i)
          if (MATH_ENVIRONMENT.test(kind)) out.equations++
          end = close < 0 ? source.length : close + kind.length + 6
        }
      } else if (command === 'end') {
        const env = /^\s*\{([^}]*)\}/.exec(source.slice(end))
        const kind = env?.[1] ?? ''
        end += env?.[0].length ?? 0
        const open = environments.pop()
        if (open?.name !== kind) out.problems.push(`\\end{${kind}} on line ${lineOf(source, i)} does not match \\begin{${open?.name ?? 'nothing'}}.`)
      } else if (command === 'verb') {
        const close = source.indexOf(source[end], end + 1)
        end = close < 0 ? source.length : close + 1
      } else if (!PROSE_ARGUMENT.has(command)) {
        let first = true
        while (source[end] === '{' || source[end] === '[') {
          const open = source[end]
          const next = closeOf(source, end, open, open === '{' ? '}' : ']')
          if (next < 0) {
            unclosed(`Argument of \\${command}`, i)
            end = source.length
            break
          }
          if (first && open === '{') {
            if (HEADING.test(command)) out.headings.push({ title: source.slice(end + 1, next - 1), level: LEVELS[command], start: i })
            first = false
          }
          end = next
        }
      }
      protect(i, end)
      i = end
    }
  }
  for (const at of braces) unclosed('A brace', at)
  for (const env of environments) unclosed(`Environment ${env.name}`, env.at)
  return out
}

export interface Paragraph {
  id: string
  heading: number
  start: number
  end: number
  line: number
  /** Readable text sent for analysis: protected runs become short placeholders or vanish. */
  text: string
  /** Source offset of every character of `text`, or -1 for a placeholder. */
  map: number[]
}

/** Split editable prose into paragraphs at blank lines and headings. */
export function paragraphs(doc: Latex): Paragraph[] {
  const { source, editable, headings } = doc
  const out: Paragraph[] = []
  const breaks = new Set(headings.map((h) => h.start))
  for (const m of source.matchAll(/\n[ \t]*\n|\\item\b|\\(?:begin|end)\{(?:abstract|itemize|enumerate|quote|quotation|document)\}/g)) breaks.add(m.index)
  const cuts = [0, ...[...breaks].sort((a, b) => a - b), source.length]
  for (let n = 0; n + 1 < cuts.length; n++) {
    let text = ''
    const map: number[] = []
    let placeholders = 0
    for (let i = cuts[n]; i < cuts[n + 1]; ) {
      if (editable[i]) {
        const space = /\s/.test(source[i])
        if (!space || (text && !/\s$/.test(text))) {
          text += space ? ' ' : source[i]
          map.push(i)
        }
        i++
        continue
      }
      let j = i
      while (j < cuts[n + 1] && !editable[j]) j++
      const run = source.slice(i, j)
      const standsForSomething = /^(\$|\\\(|\\[a-zA-Z]*(cite|ref|url|href)|\\verb)/.test(run)
      const literal = /^\\[%&_#$]$/.test(run) ? run[1] : run === '~' ? ' ' : standsForSomething ? `X${++placeholders}` : ''
      text += literal
      for (let k = 0; k < literal.length; k++) map.push(-1)
      i = j
    }
    const trimmed = text.replace(/\s+$/, '')
    if ((trimmed.match(/[\p{L}]{2,}/gu)?.length ?? 0) < 3) continue
    const start = map.find((m) => m >= 0) ?? cuts[n]
    out.push({
      id: `p${out.length + 1}`,
      heading: headings.reduce((found, h, k) => (h.start <= start ? k : found), -1),
      start,
      end: cuts[n + 1],
      line: lineOf(source, start),
      text: trimmed,
      map: map.slice(0, trimmed.length),
    })
  }
  return out
}

/** Translate an edit on paragraph text to the source, or null if it would touch protected syntax. */
export function toSourceEdit(paragraph: Paragraph, edit: Edit): Edit | null {
  const { map } = paragraph
  if (edit.start === edit.end) {
    const before = edit.start > 0 ? map[edit.start - 1] : -1
    const at = before >= 0 ? before + 1 : (map[edit.start] ?? -1)
    return at >= 0 ? { ...edit, start: at, end: at } : null
  }
  const first = map[edit.start]
  if (first === undefined || first < 0) return null
  for (let k = edit.start + 1; k < edit.end; k++) if (map[k] !== map[k - 1] + 1) return null
  return { ...edit, start: first, end: map[edit.end - 1] + 1 }
}

/** New text may not introduce LaTeX syntax. Characters such as % are escaped. */
export function escapeReplacement(text: string): string | null {
  // backslashes are refused here, so the ones added below can never combine with one from the input
  if (/[\\{}$^~]/.test(text)) return null
  return Array.from(text, (c) => ('%&#_'.includes(c) ? `\\${c}` : c)).join('')
}

const protectedRuns = (doc: Latex) => {
  const runs: string[] = []
  let run = ''
  for (let i = 0; i <= doc.source.length; i++) {
    if (i < doc.source.length && !doc.editable[i]) run += doc.source[i]
    else if (run) {
      if (!/^\\[%&#_]$/.test(run)) runs.push(run)
      run = ''
    }
  }
  return runs
}

/** Apply edits and prove that protected syntax survived; otherwise return the original untouched. */
export function rewriteLatex(doc: Latex, edits: Edit[]): { source: string; applied: Edit[]; refused: number; safe: boolean } {
  const applied: Edit[] = []
  let at = doc.source.length + 1
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    const replacement = escapeReplacement(edit.replacement)
    if (replacement === null || edit.end > at || doc.editable.slice(edit.start, edit.end).includes(0)) continue
    applied.push({ ...edit, replacement })
    at = edit.start
  }
  const source = applied.reduce((s, e) => s.slice(0, e.start) + e.replacement + s.slice(e.end), doc.source)
  const revised = parseLatex(source)
  const before = protectedRuns(doc)
  const after = protectedRuns(revised)
  const safe = before.length === after.length && before.every((run, i) => run === after[i]) && revised.problems.length <= doc.problems.length
  return safe ? { source, applied: applied.reverse(), refused: edits.length - applied.length, safe } : { source: doc.source, applied: [], refused: edits.length, safe }
}

export interface BibEntry {
  key: string
  title: string
  doi: string
}

export function parseBib(source: string): BibEntry[] {
  const out: BibEntry[] = []
  for (const m of source.matchAll(/@(\w+)\s*\{\s*([^,\s}]+)\s*,/g)) {
    if (/^(comment|string|preamble)$/i.test(m[1])) continue
    const open = source.indexOf('{', m.index)
    const end = closeOf(source, open, '{', '}')
    const body = source.slice(m.index + m[0].length, end < 0 ? source.length : end - 1)
    const field = (name: string) => new RegExp(`\\b${name}\\s*=\\s*[{"]+([^}"]*)`, 'i').exec(body)?.[1].trim() ?? ''
    out.push({ key: m[2], title: field('title'), doi: field('doi') })
  }
  return out
}
