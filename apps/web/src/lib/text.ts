/** Offsets: the API counts Unicode code points, JavaScript strings count UTF-16 units. */
export function toUtf16Offsets(text: string): (codePointOffset: number) => number {
  const map: number[] = []
  let units = 0
  for (const char of text) {
    map.push(units)
    units += char.length
  }
  map.push(units)
  return (cp) => map[Math.max(0, Math.min(cp, map.length - 1))]
}

export interface Edit {
  id: string
  start: number
  end: number
  original: string
  replacement: string
  category: string
  rule: string
  message: string
  confidence: string
}

/** Apply non-overlapping edits to plain text. */
export function applyEdits(text: string, edits: Pick<Edit, 'start' | 'end' | 'replacement'>[]): string {
  return [...edits]
    .sort((a, b) => b.start - a.start)
    .reduce((acc, e) => acc.slice(0, e.start) + e.replacement + acc.slice(e.end), text)
}

export interface Segment {
  text: string
  id?: string
}

/** Cut text into plain and marked runs for highlighting. Overlapping marks are skipped. */
export function segment(text: string, marks: { start: number; end: number; id: string }[]): Segment[] {
  const out: Segment[] = []
  let at = 0
  for (const m of [...marks].sort((a, b) => a.start - b.start)) {
    if (m.start < at || m.end <= m.start) continue
    if (m.start > at) out.push({ text: text.slice(at, m.start) })
    out.push({ text: text.slice(m.start, m.end), id: m.id })
    at = m.end
  }
  if (at < text.length) out.push({ text: text.slice(at) })
  return out
}

export const countWords = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0

export function splitSentences(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = []
  const Segmenter = Intl.Segmenter
  for (const part of new Segmenter('en', { granularity: 'sentence' }).segment(text)) {
    const trimmed = part.segment.trim()
    if (!trimmed) continue
    const start = part.index + part.segment.indexOf(trimmed)
    out.push({ start, end: start + trimmed.length, text: trimmed })
  }
  return out
}
