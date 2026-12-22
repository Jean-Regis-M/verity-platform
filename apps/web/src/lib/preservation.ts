/**
 * The preservation lock: a rewrite may not change what a passage claims. Each protected kind of
 * content is listed before and after; any difference blocks the change. This is a strict lexical
 * check, not an understanding of meaning, so it can block harmless edits and cannot prove
 * that a permitted edit keeps the meaning. A person still reviews every change.
 */
const list = (words: string) => new RegExp(`\\b(?:${words})\\b`, 'giu')

const PROTECTED: [string, RegExp][] = [
  ['number or unit', /\d+(?:[.,]\d+)*(?:\s?(?:%|‰|°C|ms|GB|MB|kg|km|Hz|x\b))?/gu],
  ['number written as a word', list('zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|million|billion|half|twice|double')],
  ['citation', /\[\d[\d,;\s–-]*\]|\(\p{Lu}[^()]*?(?:19|20)\d\d[a-z]?\)|\bX\d+\b|10\.\d{4,9}\/\S+/gu],
  ['negation', list("no|not|never|none|neither|nor|without|cannot|can't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|won't|fail|fails|failed|unable")],
  ['certainty', list('may|might|could|can|will|would|should|must|possibly|probably|likely|unlikely|perhaps|suggest|suggests|suggested|indicate|indicates|appear|appears|seem|seems|preliminary|potentially|prove|proves|proved|demonstrate|demonstrates|show|shows|confirm|confirms')],
  ['cause or association', list('cause|causes|caused|because|therefore|thus|hence|leads? to|results? in|due to|correlate|correlates|correlated|correlation|associate|associated|association|predict|predicts')],
  ['scope', list('all|every|each|any|some|most|many|few|only|always|often|sometimes|rarely|generally|typically|mainly|primarily|partly|limited')],
  ['comparison', list('more|less|fewer|higher|lower|better|worse|greater|smaller|increase|increases|increased|decrease|decreases|decreased|improve|improves|improved|outperform|outperforms|significantly|faster|slower|larger|longer|shorter|stronger|weaker|older|younger|cheaper|harder|easier')],
  // words whose opposite reverses a finding
  ['direction or role', list('before|after|above|below|positive|positively|negative|negatively|significant|insignificant|nonsignificant|accept|accepts|accepted|reject|rejects|rejected|retain|retains|retained|include|includes|included|exclude|excludes|excluded|maximum|minimum|maximise|minimise|maximize|minimize|independent|dependent|present|absent|success|failure|single|several|multiple')],
  ['inequality or sign', /[<>≤≥=±]/gu],
  ['name or acronym', /\b(?:\p{Lu}[\p{Lu}\d-]+s?|\p{L}+-?\d[\p{L}\d.-]*|\p{Lu}\p{Ll}+\p{Lu}\p{L}*)\b/gu],
]

/** Wording changes that keep the meaning, applied to both sides before comparing. */
const EQUIVALENT: [RegExp, string][] = [
  [/\bin order to\b/gi, 'to'],
  [/\bevery\b/gi, 'each'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\b(?:is|are) able to\b/gi, 'can'],
  [/\b(?:has|have) the ability to\b/gi, 'can'],
  [/\ba (?:large )?(?:number|majority) of\b/gi, 'many'],
  [/\bit is important to note that\b/gi, ''],
]

/** “shows” and “show” make the same claim; only agreement differs. */
const base = (word: string) => word.toLowerCase().replace(/^(suggest|indicate|appear|seem|prove|demonstrate|show|confirm|cause|predict|include|exclude|accept|reject|retain)s$/, '$1')

const FUNCTION_WORDS = new Set('a an the and or but so also moreover furthermore however thus is are was were be been being to of in on at by for with from as it its this that these those we our they their'.split(' '))
const stem = (word: string) => word.replace(/(?:ing|ed|es|s)$/, '')

/**
 * Content words replaced or moved. The lock above knows only listed kinds of claim; a swapped method,
 * population or subject shows up here, as something for a person to read. It never blocks or decides.
 */
export function wordingToCheck(before: string, after: string): string {
  const content = (text: string) => (text.toLowerCase().match(/[\p{L}]+/gu) ?? []).filter((w) => !FUNCTION_WORDS.has(w)).map(stem)
  const a = content(before)
  const b = content(after)
  const lost = a.filter((w) => !b.includes(w))
  const added = b.filter((w) => !a.includes(w))
  if (lost.length && added.length) return `words replaced: ${lost.slice(0, 4).join(', ')} with ${added.slice(0, 4).join(', ')}`
  const common = a.filter((w) => b.includes(w))
  const other = b.filter((w) => a.includes(w))
  return common.join() !== other.join() ? 'the same words in a different order' : ''
}

export interface Violation {
  kind: string
  lost: string[]
  added: string[]
}

export function protectedChanges(before: string, after: string): Violation[] {
  const normal = (text: string) => EQUIVALENT.reduce((t, [from, to]) => t.replace(from, to), text)
  const out: Violation[] = []
  for (const [kind, pattern] of PROTECTED) {
    const count = new Map<string, number>()
    for (const m of normal(before).matchAll(pattern)) count.set(base(m[0]), (count.get(base(m[0])) ?? 0) + 1)
    for (const m of normal(after).matchAll(pattern)) count.set(base(m[0]), (count.get(base(m[0])) ?? 0) - 1)
    const lost = [...count].filter(([, n]) => n > 0).map(([w]) => w)
    const added = [...count].filter(([, n]) => n < 0).map(([w]) => w)
    if (lost.length || added.length) out.push({ kind, lost, added })
  }
  return out
}

export const describeViolations = (violations: Violation[]) =>
  violations.map((v) => `${v.kind}${v.lost.length ? ` removed: ${v.lost.join(', ')}` : ''}${v.added.length ? ` added: ${v.added.join(', ')}` : ''}`).join('; ')

/** The sentence around [start, end) before and after one change. */
export function sentenceAround(text: string, start: number, end: number, replacement: string): [string, string] {
  let from = 0
  for (const m of text.slice(0, start).matchAll(/[.!?]["”)]?\s+/g)) from = m.index + m[0].length
  const next = /[.!?](?=["”)]?(?:\s|$))/.exec(text.slice(end))
  const to = next ? end + next.index + 1 : text.length
  return [text.slice(from, to), text.slice(from, start) + replacement + text.slice(end, to)]
}
