/**
 * What changed between two analysed versions, and whether that is an improvement. A verdict rests only
 * on checks that ran completely, with the same settings, on both versions. The AI-associated signal is
 * reported but never counts: a changed model output says nothing about who wrote the text.
 */
import type { PaperFinding } from './analyze'
import { describeViolations, protectedChanges, wordingToCheck } from './preservation'
import type { Version } from './versions'

export type Status = 'Verified improvement' | 'Partial improvement' | 'No material improvement detected' | 'Regression detected' | 'Inconclusive'
export type Direction = 'better' | 'worse' | 'same' | 'not comparable'

export interface Measure {
  name: string
  before: string
  after: string
  change: string
  direction: Direction
  meaning: string
}

export interface Comparison {
  status: Status
  reasons: string[]
  overlap: number
  identical: boolean
  measures: Measure[]
  findings: { resolved: PaperFinding[]; removed: PaperFinding[]; remaining: PaperFinding[]; introduced: PaperFinding[] }
  concerns: string[]
  meaning: { where: string; before: string; after: string; changes: string }[]
  wording: { where: string; before: string; after: string; changes: string }[]
  sections: { title: string; before: number; after: number; signal: string }[]
  paragraphs: { unchanged: number; revised: number; removed: number; added: number }
  notes: string[]
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

function shingles(text: string, n = 5) {
  const w = words(text)
  const out = new Set<string>()
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '))
  if (!out.size && w.length) out.add(w.join(' '))
  return out
}

const whole = (v: Version) => v.paper.blocks.map((b) => b.text).join(' ')

/** Share of the shorter version's word sequences that also appear in the other: 0 unrelated, 1 the same. */
export function similarityOfVersions(a: Version, b: Version) {
  const x = shingles(whole(a))
  const y = shingles(whole(b))
  const shared = [...x].filter((s) => y.has(s)).length
  return x.size && y.size ? shared / Math.min(x.size, y.size) : 0
}

/** Pair each earlier paragraph with the later one it most likely became. */
export function matchParagraphs(before: { id: string; text: string }[], after: { id: string; text: string }[]) {
  const later = after.map((b) => new Set(words(b.text)))
  const candidates: [number, number, number][] = []
  before.forEach((a, i) => {
    const set = new Set(words(a.text))
    later.forEach((other, j) => {
      const shared = [...set].filter((w) => other.has(w)).length
      const jaccard = shared / (set.size + other.size - shared || 1)
      const contained = shared / (Math.min(set.size, other.size) || 1)
      const same = a.text === after[j].text
      if (same || jaccard >= 0.35 || (contained >= 0.75 && shared >= 8)) candidates.push([same ? 2 : jaccard, i, j])
    })
  })
  const pairs = new Map<string, string>()
  const taken = new Set<number>()
  for (const [, i, j] of candidates.sort((p, q) => q[0] - p[0])) {
    if (pairs.has(before[i].id) || taken.has(j)) continue
    pairs.set(before[i].id, after[j].id)
    taken.add(j)
  }
  return pairs
}

/** Items of `a` that `b` has fewer of. */
function missing(a: string[], b: string[]) {
  const left = new Map<string, number>()
  for (const item of b) left.set(item, (left.get(item) ?? 0) + 1)
  return a.filter((item) => {
    const n = left.get(item) ?? 0
    if (n) left.set(item, n - 1)
    return !n
  })
}

const key = (f: PaperFinding) =>
  f.category === 'citation' ? `citation|${f.explanation}` : `${f.category}|${f.category === 'similarity' ? '' : f.evidence}|${f.excerpt.toLowerCase().replace(/\s+/g, ' ').trim()}`

const unattributed = (f: PaperFinding) => /^(unattributed|uncited)/.test(f.explanation)
const short = (items: string[]) => `${items.slice(0, 5).join(', ')}${items.length > 5 ? ` and ${items.length - 5} more` : ''}`
const signed = (n: number, digits = 0) => `${n > 0 ? '+' : ''}${n.toFixed(digits)}`

export function compareVersions(a: Version, b: Version): Comparison {
  const notes: string[] = []
  const reasons: string[] = []
  const overlap = similarityOfVersions(a, b)
  const identical = a.fingerprint === b.fingerprint
  const pairs = matchParagraphs(a.paper.blocks, b.paper.blocks)
  const later = new Map(b.paper.blocks.map((x) => [x.id, x]))

  // findings
  const pool = new Map<string, PaperFinding[]>()
  for (const f of b.analysis.findings) pool.set(key(f), [...(pool.get(key(f)) ?? []), f])
  const resolved: PaperFinding[] = []
  const removed: PaperFinding[] = []
  const remaining: PaperFinding[] = []
  const reworded: PaperFinding[] = []
  for (const f of a.analysis.findings) {
    const match = pool.get(key(f))?.shift()
    if (match) {
      // the same words are still there; adding a citation or quotation marks settles a similarity finding
      if (f.category === 'similarity' && unattributed(f) && !unattributed(match)) resolved.push(f)
      else remaining.push(match)
    } else if (f.blockId && !pairs.has(f.blockId)) removed.push(f)
    else {
      resolved.push(f)
      if (f.category === 'similarity' && unattributed(f)) {
        const before = a.paper.blocks.find((x) => x.id === f.blockId)?.text ?? ''
        const after = later.get(pairs.get(f.blockId) ?? '')?.text ?? ''
        const marks = (t: string) => (t.match(/\bX\d+\b|\[\d[\d,;\s–-]*\]|\((?:[^()]*?)(?:19|20)\d\d[a-z]?\)|[“"]/gu) ?? []).length
        if (marks(after) <= marks(before)) reworded.push(f)
      }
    }
  }
  const introduced = [...pool.values()].flat()

  // measures
  const failed = (v: Version, step: string) => v.analysis.unprocessed.some((u) => u.startsWith(step))
  const measure = (name: string, meaning: string, ran: boolean, x: number, y: number, show: (n: number) => string, unit: string, material: number): Measure => {
    if (!ran) return { name, meaning, before: '–', after: '–', change: 'not comparable', direction: 'not comparable' }
    const diff = y - x
    return { name, meaning, before: show(x), after: show(y), change: diff ? `${signed(diff, unit ? 1 : 0)}${unit}` : 'no change', direction: Math.abs(diff) < material || !diff ? 'same' : diff < 0 ? 'better' : 'worse' }
  }
  const count = (v: Version, category: string) => v.analysis.findings.filter((f) => f.category === category && f.evidence !== 'missing DOI').length
  const rate = (v: Version, category: string) => (1000 * count(v, category)) / Math.max(v.paper.words, 1)
  const writingRan = !failed(a, 'Writing review') && !failed(b, 'Writing review')
  const grammarRan = a.options.grammar && b.options.grammar && !failed(a, 'Grammar check') && !failed(b, 'Grammar check') && a.engine === b.engine
  const similarityRan = a.options.similarity && b.options.similarity && a.options.live === b.options.live && !failed(a, 'Similarity') && !failed(b, 'Similarity')
  const share = (v: Version) => (100 * v.analysis.similarity.matchedWords) / Math.max(v.analysis.similarity.checkedWords, 1)
  const measures = [
    measure('Words in matching passages', 'Share of checked words that match a listed source. Lower needs less investigation.', similarityRan, share(a), share(b), (n) => `${n.toFixed(1)}%`, ' pp', 1),
    measure('Citation problems', 'Missing, uncited or duplicated references and broken cross-references.', true, count(a, 'citation'), count(b, 'citation'), String, '', 1),
    measure('Writing alerts per 1,000 words', 'Rule-based style and clarity findings.', writingRan, rate(a, 'writing'), rate(b, 'writing'), (n) => n.toFixed(1), ' per 1,000', 0.5),
    measure('Grammar alerts per 1,000 words', 'Spelling and grammar findings left after filtering likely false alarms.', grammarRan, rate(a, 'grammar'), rate(b, 'grammar'), (n) => n.toFixed(1), ' per 1,000', 0.5),
  ]

  // what was preserved
  const concerns: string[] = []
  const lost = (name: string, x: string[], y: string[]) => {
    const gone = missing(x, y)
    if (gone.length) concerns.push(`${name} in the earlier version but not in this one: ${short(gone)}`)
  }
  lost('Citations', a.inventory.citations, b.inventory.citations)
  lost('References', a.inventory.references, b.inventory.references)
  lost('Equations or tables (changed or removed)', a.inventory.equations, b.inventory.equations)
  lost('Labels', a.inventory.labels, b.inventory.labels)
  lost('Numbers', a.inventory.numbers, b.inventory.numbers)
  const newNumbers = missing(b.inventory.numbers, a.inventory.numbers)
  if (newNumbers.length) notes.push(`Numbers that are new in this version: ${short(newNumbers)}. Check that they are intended.`)
  const titles = (v: Version) => v.paper.sections.map((s) => s.title.toLowerCase())
  lost('Sections', titles(a), titles(b))
  if (b.paper.words < a.paper.words * 0.8 && a.paper.words - b.paper.words >= 50) concerns.push(`The document is ${Math.round(100 - (100 * b.paper.words) / a.paper.words)}% shorter.`)
  if (reworded.length)
    concerns.push(`${reworded.length} matching passage(s) were reworded without adding a citation or quotation. Changing the wording does not give the source its credit.`)

  const newCitations = introduced.filter((f) => f.category === 'citation' && f.evidence !== 'missing DOI')
  if (newCitations.length) concerns.push(`New citation problems: ${short(newCitations.map((f) => f.explanation))}`)

  const meaning: Comparison['meaning'] = []
  const wording: Comparison['wording'] = []
  let unchanged = 0
  let revised = 0
  for (const block of a.paper.blocks) {
    const next = later.get(pairs.get(block.id) ?? '')
    if (!next) continue
    if (next.text === block.text) {
      unchanged++
      continue
    }
    revised++
    const changes = protectedChanges(block.text, next.text)
    if (changes.length) meaning.push({ where: next.where, before: block.text, after: next.text, changes: describeViolations(changes) })
    else {
      const check = wordingToCheck(block.text, next.text)
      if (check) wording.push({ where: next.where, before: block.text, after: next.text, changes: check })
    }
  }
  const paragraphs = { unchanged, revised, removed: a.paper.blocks.length - unchanged - revised, added: b.paper.blocks.length - unchanged - revised }

  const sections = b.paper.sections.map((s, i) => {
    const total = (v: Version, title: string) => v.analysis.findings.filter((f) => f.section === title).length
    const was = a.analysis.sections[a.paper.sections.findIndex((x) => x.title.toLowerCase() === s.title.toLowerCase())]?.signal
    const now = b.analysis.sections[i]?.signal ?? ''
    return { title: s.title, before: total(a, s.title), after: total(b, s.title), signal: was && was !== now ? `${was} to ${now}` : now }
  })

  if (a.engine !== b.engine) notes.push('VERITY’s analysis rules changed between the two versions, so grammar alerts are not compared.')
  if (a.analysis.modelVersions.join() !== b.analysis.modelVersions.join()) notes.push('The detection model version, or which sections were long enough for it, differs between the versions.')
  if (a.options.similarity && b.options.similarity && a.options.live !== b.options.live) notes.push('One version searched public sources and the other did not, so matches are not compared.')
  if (similarityRan && a.options.live) notes.push('Public search results can change from day to day, so a difference in matches may come from the sources.')
  notes.push('The AI-associated signal is shown per section as an observed change in model output. It is not evidence about authorship and does not affect the verdict.')

  // verdict
  const better = measures.filter((m) => m.direction === 'better')
  const worse = measures.filter((m) => m.direction === 'worse')
  const incomplete = a.analysis.unprocessed.length + b.analysis.unprocessed.length > 0
  const fixed = resolved.filter((f) => !reworded.includes(f))
  let status: Status
  if (identical) {
    status = 'No material improvement detected'
    reasons.push('The two versions have the same text.')
  } else if (overlap < 0.2) {
    status = 'Inconclusive'
    reasons.push('The two files share too little text to be treated as versions of one document.')
  } else if (better.length) {
    const limits = [
      worse.length && `${worse.map((m) => m.name.toLowerCase()).join(', ')} got worse`,
      concerns.length && 'some content needs your check',
      meaning.length && 'some paragraphs changed what they claim',
      incomplete && 'part of the analysis did not finish',
      !fixed.length && 'the gains come from removed text rather than fixed problems',
    ].filter(Boolean) as string[]
    status = limits.length ? 'Partial improvement' : 'Verified improvement'
    reasons.push(`Better: ${better.map((m) => m.name.toLowerCase()).join(', ')}.`, ...limits.map((l) => `${l[0].toUpperCase()}${l.slice(1)}.`))
  } else if (worse.length || concerns.length || meaning.length) {
    // nothing got better, and something was lost or now says something else
    status = 'Regression detected'
    if (worse.length) reasons.push(`Worse: ${worse.map((m) => m.name.toLowerCase()).join(', ')}.`)
    if (concerns.length) reasons.push('Some content needs your check.')
    if (meaning.length) reasons.push('Some paragraphs changed what they claim. If you meant to change them, this is expected.')
  } else if (incomplete) {
    status = 'Inconclusive'
    reasons.push('Part of the analysis did not finish. Run it again.')
  } else {
    status = 'No material improvement detected'
    reasons.push('The measured checks did not change enough to matter.')
  }
  return { status, reasons, overlap, identical, measures, findings: { resolved: fixed, removed, remaining, introduced }, concerns, meaning, wording, sections, paragraphs, notes }
}
