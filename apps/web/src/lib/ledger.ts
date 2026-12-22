/**
 * A contribution ledger and argument checks. Sentences are picked out by the phrases authors use
 * to announce them; nothing is inferred or generated, so every entry can be read in the paper.
 */
import type { Paper } from './paper'
import { splitSentences } from './text'

export interface Claim {
  id: string
  kind: 'contribution' | 'research question' | 'result' | 'limitation' | 'future work'
  text: string
  section: string
  where: string
  numbers: string[]
  citations: string[]
  /** The author's own claim, or something reported from cited work. */
  attribution: "authors' statement" | 'attributed to cited work'
}
export interface ArgumentCheck {
  problem: string
  detail: string
  action: string
}

const CUES: [Claim['kind'], RegExp][] = [
  ['research question', /\b(?:research questions?|we (?:ask|investigate whether|examine whether)|RQ\d)\b|\?$/i],
  ['limitation', /\b(?:limitations?|we did not|we do not|does not (?:generali[sz]e|cover|handle)|remains? (?:unclear|unsolved|open)|is limited|are limited)\b/i],
  ['future work', /\b(?:future (?:work|research|studies)|we plan to|left for)\b/i],
  ['contribution', /\b(?:we (?:propose|introduce|present|develop|design|contribute|build|release|construct)|(?:our|main|key) contributions?|this (?:paper|work|study|article) (?:proposes|introduces|presents|develops|contributes))\b/i],
  ['result', /\b(?:we (?:show|find|found|demonstrate|observe|achieve|report)|results? (?:show|indicate|suggest|demonstrate)|(?:our|the proposed) (?:method|model|approach|system) (?:achieves|outperforms|improves|reduces))\b/i],
]
const NUMBER = /\d+(?:\.\d+)?\s?%|\b\d+(?:\.\d+)?x\b|\b\d+\.\d+\b/g
const CITATION = /\[\d[\d,\s–-]*\]|\(\p{Lu}[^()]*?(?:19|20)\d\d[a-z]?\)|\p{Lu}\p{L}+ et al\.\s?\(\d{4}\)|\bX\d+\b/gu
const REFERENCES = /\b(references|bibliography|works cited)\b/i

export function contributionLedger(paper: Paper): Claim[] {
  const out: Claim[] = []
  for (const block of paper.blocks) {
    const section = paper.sections[block.section].title
    if (REFERENCES.test(section)) continue
    for (const sentence of splitSentences(block.text)) {
      const kind = CUES.find(([, cue]) => cue.test(sentence.text))?.[0]
      if (!kind || sentence.text.length < 30 || sentence.text.length > 600) continue
      const citations = sentence.text.match(CITATION) ?? []
      const own = /\b(?:we|our|this (?:paper|work|study))\b/i.test(sentence.text)
      out.push({
        id: `C${String(out.length + 1).padStart(2, '0')}`,
        kind,
        text: sentence.text,
        section,
        where: block.where,
        numbers: sentence.text.replace(CITATION, '').match(NUMBER) ?? [],
        citations,
        attribution: citations.length && !own ? 'attributed to cited work' : "authors' statement",
      })
    }
  }
  return out.slice(0, 120)
}

export function argumentChecks(paper: Paper, claims: Claim[]): ArgumentCheck[] {
  const out: ArgumentCheck[] = []
  const add = (problem: string, detail: string, action: string) => out.push({ problem, detail, action })
  const titles = paper.sections.map((s) => s.title.toLowerCase())
  const has = (pattern: RegExp) => titles.some((t) => pattern.test(t))

  for (const [name, pattern] of [['abstract', /abstract/], ['method', /method|approach|design|model|materials/], ['results', /result|experiment|evaluation|finding/], ['limitations', /limitation|threats/], ['conclusion', /conclu/]] as const) {
    if (name === 'limitations' && claims.some((c) => c.kind === 'limitation')) continue
    if (!has(pattern)) add('Section not recognised', `No ${name} section was found. It may use a different heading.`, `Check that the paper states its ${name} clearly.`)
  }
  if (!claims.some((c) => c.kind === 'contribution')) add('Contribution not stated', 'No sentence announces what the paper proposes or introduces.', 'State the contribution plainly, for example in the introduction.')

  const textOf = (pattern: RegExp) => paper.blocks.filter((b) => pattern.test(paper.sections[b.section].title)).map((b) => b.text).join(' ')
  const summary = textOf(/abstract|conclu/i)
  const body = paper.blocks.filter((b) => !/abstract|conclu|references/i.test(paper.sections[b.section].title)).map((b) => b.text).join(' ')
  const missing = [...new Set(summary.match(NUMBER) ?? [])].filter((n) => !body.includes(n.replace(/\s/g, '')) && !body.includes(n))
  if (missing.length) add('Number only in the summary', `${missing.join(', ')} appears in the abstract or conclusion but not in the body.`, 'Show where each summary figure comes from, or correct it.')

  for (const claim of claims) {
    if (claim.kind === 'limitation' || claim.kind === 'future work') continue
    const strong = /\b(?:prove[sd]?|guarantee[sd]?|always|never fails|for the first time|state-of-the-art|the first\b)/i.exec(claim.text)
    if (strong) add('Strong claim to verify', `${claim.id} uses “${strong[0]}”: ${claim.text}`, 'Make sure the evidence supports it, or qualify it.')
    else if (/\bsignificant(?:ly)?\b/i.test(claim.text) && !/p\s?[<=]|confidence interval|±|\bCI\b/i.test(textOf(/result|experiment|evaluation/i)))
      add('“Significant” without a statistical test', `${claim.id}: ${claim.text}`, 'Report the test and its result, or use a word that does not imply one.')
  }

  const seen = new Map<string, string>()
  for (const block of paper.blocks) {
    const section = paper.sections[block.section].title
    if (REFERENCES.test(section)) continue
    for (const s of splitSentences(block.text)) {
      if (s.text.length < 80) continue
      const key = s.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')
      const first = seen.get(key)
      if (first) add('Repeated sentence', `In ${first} and ${section}: ${s.text}`, 'Keep it once, or say something new the second time.')
      else seen.set(key, section)
    }
  }

  const all = paper.blocks.filter((b) => !REFERENCES.test(paper.sections[b.section].title)).map((b) => b.text).join(' ')
  const hyphenated = new Set(all.toLowerCase().match(/\b\p{Ll}{3,}-\p{Ll}{3,}\b/gu) ?? [])
  const lower = all.toLowerCase()
  for (const term of hyphenated) {
    const open = term.replace('-', ' ')
    const count = (t: string) => lower.split(t).length - 1
    // compound modifiers are hyphenated before a noun only, so require repeated use of both forms
    if (count(term) >= 3 && count(open) >= 3) add('Term written two ways', `“${term}” (${count(term)}) and “${open}” (${count(open)}).`, 'Choose one form where the grammar allows it.')
  }
  const words = all.match(/\p{L}+/gu)?.length ?? 0
  const dashes = all.match(/—| -- | – /g)?.length ?? 0
  if (dashes >= 5 && dashes / Math.max(words, 1) > 0.004) add('Frequent dashes', `${dashes} dashes in ${words} words.`, 'Where a dash joins two ideas, try two sentences or a comma.')
  return out.slice(0, 60)
}
