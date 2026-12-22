/** Citation and cross-reference checks, and optional DOI verification against Crossref. */
import type { Paper } from './paper'

export interface Issue {
  kind: 'missing reference' | 'uncited reference' | 'broken cross-reference' | 'missing DOI' | 'duplicate key'
  severity: 'high' | 'medium' | 'low'
  detail: string
  blockId?: string
}
export interface Reference {
  key: string
  text: string
  doi: string
}
export interface CitationReport {
  style: 'LaTeX keys' | 'numbered' | 'author and year' | 'none found'
  citations: number
  references: Reference[]
  issues: Issue[]
}

const DOI = /\b10\.\d{4,9}\/[^\s"<>{}]+/
export const findDoi = (text: string) => DOI.exec(text)?.[0].replace(/[.,;)\]]+$/, '') ?? ''

const unique = <T,>(items: T[]) => [...new Set(items)]

/**
 * Page layout breaks one reference over several paragraphs. Where entries end with their year
 * (the usual style in computing), rejoin the text and split it there. Styles with "(2020)."
 * put the year first, so their paragraphs are kept as they are.
 */
function entriesOf(blocks: string[]): string[] {
  const all = blocks.join(' ')
  const yearLast = all.split(/(?<=[,\s](?:19|20)\d\d[a-z]?\.(?:\s+URL\s+\S+)?)\s+(?=\p{Lu})/u)
  const yearFirst = all.match(/\((?:19|20)\d\d[a-z]?\)/g)?.length ?? 0
  return yearLast.length > 1 && yearLast.length > yearFirst ? yearLast : blocks
}

export function checkCitations(paper: Paper): CitationReport {
  const issues: Issue[] = []
  if (paper.latex) {
    const docs = paper.latex.files.map((f) => f.doc)
    const cited = docs.flatMap((d) => d.citeKeys)
    const entries = paper.latex.bib
    const keys = [...entries.map((e) => e.key), ...docs.flatMap((d) => d.bibKeys)]
    const references = entries.map((e) => ({ key: e.key, text: e.title || e.key, doi: e.doi }))
    for (const key of unique(cited))
      if (!keys.includes(key))
        issues.push({ kind: 'missing reference', severity: keys.length ? 'high' : 'low', detail: keys.length ? `\\cite{${key}} has no entry in the bibliography.` : `\\cite{${key}} could not be checked because no bibliography was supplied.` })
    if (!cited.includes('*'))
      for (const key of unique(keys)) if (!cited.includes(key)) issues.push({ kind: 'uncited reference', severity: 'low', detail: `Reference "${key}" is never cited.` })
    for (const key of unique(keys.filter((k, i) => keys.indexOf(k) !== i))) issues.push({ kind: 'duplicate key', severity: 'medium', detail: `Two references share the key "${key}".` })
    for (const e of entries) if (!e.doi) issues.push({ kind: 'missing DOI', severity: 'low', detail: `Reference "${e.key}" has no DOI field.` })
    const labels = docs.flatMap((d) => d.labels)
    for (const ref of unique(docs.flatMap((d) => d.refs))) if (!labels.includes(ref)) issues.push({ kind: 'broken cross-reference', severity: 'high', detail: `\\ref{${ref}} points to a label that does not exist.` })
    for (const label of unique(labels.filter((l, i) => labels.indexOf(l) !== i))) issues.push({ kind: 'duplicate key', severity: 'medium', detail: `The label "${label}" is defined more than once.` })
    return { style: cited.length || keys.length ? 'LaTeX keys' : 'none found', citations: cited.length, references, issues }
  }

  const listSections = new Set(paper.sections.flatMap((s, i) => (/\b(references|bibliography|works cited)\b/i.test(s.title) ? [i] : [])))
  const body = paper.blocks.filter((b) => !listSections.has(b.section))
  const list = paper.blocks.filter((b) => listSections.has(b.section))
  const numbered: { n: number; blockId: string }[] = []
  for (const block of body)
    for (const m of block.text.matchAll(/\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3})*)\]/g))
      for (const part of m[1].split(',')) {
        const [from, to = from] = part.split(/[–-]/).map(Number)
        for (let n = from; n <= Math.min(to, from + 50); n++) numbered.push({ n, blockId: block.id })
      }

  if (numbered.length) {
    // entries may have been joined into one paragraph by PDF extraction
    const entries = list.map((b) => b.text).join(' ').split(/(?=\[\d{1,3}\]\s)/).filter((e) => /^\[\d/.test(e))
    const references = entries.map((e) => ({ key: /^\[(\d+)\]/.exec(e)![1], text: e.replace(/^\[\d+\]\s*/, '').trim(), doi: findDoi(e) }))
    const keys = new Set(references.map((r) => +r.key))
    const seen = new Set<number>()
    for (const c of numbered) {
      if (!keys.has(c.n) && !seen.has(c.n))
        issues.push({ kind: 'missing reference', severity: references.length ? 'high' : 'low', blockId: c.blockId, detail: references.length ? `[${c.n}] is cited but is not in the reference list.` : `[${c.n}] could not be checked because no numbered reference list was recognised.` })
      seen.add(c.n)
    }
    for (const r of references) {
      if (!seen.has(+r.key)) issues.push({ kind: 'uncited reference', severity: 'low', detail: `Reference [${r.key}] is never cited.` })
      if (!r.doi) issues.push({ kind: 'missing DOI', severity: 'low', detail: `Reference [${r.key}] shows no DOI.` })
    }
    return { style: 'numbered', citations: numbered.length, references, issues }
  }

  const references = entriesOf(list.map((b) => b.text)).map((text, i) => ({ key: String(i + 1), text, doi: findDoi(text) }))
  const cited: { name: string; year: string; blockId: string }[] = []
  for (const block of body)
    for (const m of block.text.matchAll(/(\p{Lu}[\p{L}'’-]+)(?:\s+et al\.|\s+(?:and|&)\s+\p{Lu}[\p{L}'’-]+)?,?\s*\(?((?:19|20)\d\d)[a-z]?(?=[);,])/gu))
      cited.push({ name: m[1], year: m[2], blockId: block.id })
  const matches = (r: Reference, c: { name: string; year: string }) => r.text.includes(c.name) && r.text.includes(c.year)
  const reported = new Set<string>()
  for (const c of cited) {
    const id = `${c.name} ${c.year}`
    if (references.length && !reported.has(id) && !references.some((r) => matches(r, c)))
      issues.push({ kind: 'missing reference', severity: 'medium', blockId: c.blockId, detail: `${c.name} (${c.year}) is cited but no matching reference was recognised.` })
    reported.add(id)
  }
  for (const r of references) {
    if (cited.length && !cited.some((c) => matches(r, c))) issues.push({ kind: 'uncited reference', severity: 'low', detail: `No in-text citation was found for: ${r.text.slice(0, 90)}` })
  }
  return { style: cited.length ? 'author and year' : 'none found', citations: cited.length, references, issues }
}

export interface DoiCheck {
  doi: string
  status: 'found' | 'title differs' | 'not found' | 'could not check'
  registeredTitle: string
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])

/** Sends only the DOI to Crossref. A DOI missing from Crossref may belong to another registry. */
export async function verifyDois(references: Reference[], signal?: AbortSignal, done?: (n: number) => void): Promise<DoiCheck[]> {
  const out: DoiCheck[] = []
  for (const [i, ref] of references.filter((r) => r.doi).slice(0, 60).entries()) {
    signal?.throwIfAborted()
    try {
      const response = await fetch(`https://api.crossref.org/works/${encodeURIComponent(ref.doi)}`, { signal })
      if (response.status === 404) out.push({ doi: ref.doi, status: 'not found', registeredTitle: '' })
      else if (!response.ok) out.push({ doi: ref.doi, status: 'could not check', registeredTitle: '' })
      else {
        const title: string = (await response.json()).message.title?.[0] ?? ''
        const registered = words(title)
        const here = words(ref.text)
        const shared = [...registered].filter((w) => here.has(w)).length
        out.push({ doi: ref.doi, status: !registered.size || shared / registered.size >= 0.6 ? 'found' : 'title differs', registeredTitle: title })
      }
    } catch (error) {
      if (signal?.aborted) throw error
      out.push({ doi: ref.doi, status: 'could not check', registeredTitle: '' })
    }
    done?.(i + 1)
  }
  return out
}
