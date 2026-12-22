/**
 * Grammar checkers are written for typed prose. Research papers, and PDF text above all, are full of
 * names, model identifiers, table cells and layout debris that look like errors. These rules say which
 * alerts are very likely false, and the caller reports how many it hid.
 */
import type { Suggestion } from './harper'

export interface Vocabulary {
  counts: Map<string, number>
}

const stem = (word: string) => word.toLowerCase().replace(/[’'�]s$/, '')

export function vocabulary(text: string): Vocabulary {
  const counts = new Map<string, number>()
  for (const word of text.match(/[\p{L}\p{N}’'-]+/gu) ?? []) counts.set(stem(word), (counts.get(stem(word)) ?? 0) + 1)
  return { counts }
}

/** A table row, equation or axis label rather than a sentence. */
function notProse(text: string, start: number) {
  const from = Math.max(text.lastIndexOf('\n', start) + 1, 0)
  const to = text.indexOf('\n', start)
  const tokens = text.slice(from, to < 0 ? text.length : to).split(/\s+/).filter(Boolean)
  const words = tokens.filter((t) => /^[(“"]?\p{L}{2,}[\p{L}’'-]*[)”",.;:]?$/u.test(t) || /^[aAI]$/.test(t))
  return tokens.length >= 6 && words.length / tokens.length < 0.6
}

/** Why an alert is probably false, or null to keep it. `pdf` enables the rules for extracted layout. */
export function falseAlarm(s: Suggestion, text: string, words: Vocabulary, pdf: boolean): string | null {
  const found = s.problem.trim()
  if (/^X\d+$/.test(found)) return 'placeholder for maths or a citation'
  if (notProse(text, s.start)) return 'table, equation or figure text'
  const around = text.slice(Math.max(0, s.start - 40), s.end + 40)
  if (new RegExp(`\\S*(://|@|www\\.|\\.(com|org|ai|co|io|edu)\\b|\\.\\w+/)\\S*`).test(around.split(/\s+/).find((t) => t.includes(found)) ?? '')) return 'web or email address'

  if (s.kind === 'Spelling' || s.kind === 'Capitalization') {
    const word = found.replace(/[’'�]s$/, '')
    if (s.kind === 'Spelling') {
      if (word.length <= 2 || /^\p{L}\.$/u.test(word)) return 'symbol or initial'
      if (/\p{N}/u.test(word) || /.\p{Lu}/u.test(word)) return 'identifier or acronym'
      if ((words.counts.get(stem(word)) ?? 0) >= 3) return 'term used throughout the document'
    }
    if (/^\p{Lu}/u.test(word) && !/(^|[.!?]\s+)$/.test(text.slice(0, s.start))) return 'name'
    if (pdf && s.kind === 'Capitalization') return 'layout of the PDF'
  }
  if (s.kind === 'Repetition' && found === found.toUpperCase()) return 'table, equation or figure text'
  // one capital letter is a variable or a label, not an abbreviation of "bytes"
  if (found.length === 1 && /\p{Lu}/u.test(found)) return 'symbol or initial'
  if (pdf && (s.kind === 'Formatting' || s.kind === 'Punctuation')) return 'layout of the PDF'
  return null
}

/** Remove running headers, footers and page numbers that PDF extraction mixes into the text. */
export function stripFurniture(pages: string[]): { pages: string[]; removed: number } {
  const split = pages.map((p) => p.split('\n'))
  const key = (line: string) => line.trim().replace(/\d+/g, '#')
  const edge = (lines: string[]) => {
    const filled = lines.map((l, i) => [l, i] as const).filter(([l]) => l.trim())
    return new Set([...filled.slice(0, 2), ...filled.slice(-2)].map(([, i]) => i))
  }
  const seen = new Map<string, number>()
  for (const lines of split) for (const k of new Set([...edge(lines)].map((i) => key(lines[i])))) seen.set(k, (seen.get(k) ?? 0) + 1)
  const repeated = (k: string) => pages.length >= 3 && (seen.get(k) ?? 0) >= Math.max(3, pages.length / 2)
  let removed = 0
  // PDF text often runs a header straight into the first body line
  const headers = [...seen.keys()].filter((k) => repeated(k) && k.length >= 15)
  const cleaned = split.map((lines) => {
    const at = edge(lines)
    const first = lines.findIndex((l) => l.trim())
    for (const header of headers) {
      const shape = new RegExp(`^\\s*${header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/#/g, '\\d+')}(?=\\p{L})`, 'u')
      if (first >= 0 && shape.test(lines[first])) {
        lines[first] = lines[first].replace(shape, '')
        removed++
      }
    }
    return lines
      .filter((line, i) => {
        const drop = at.has(i) && (repeated(key(line)) || (pages.length > 1 && /^\d{1,4}$/.test(line.trim())))
        if (drop) removed++
        return !drop
      })
      .join('\n')
  })
  return { pages: cleaned, removed }
}
