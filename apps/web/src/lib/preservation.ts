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
  ['comparison', list('more|less|fewer|higher|lower|better|worse|greater|smaller|increase|increases|increased|decrease|decreases|decreased|improve|improves|improved|outperform|outperforms|significantly')],
  ['name or acronym', /\b(?:\p{Lu}[\p{Lu}\d-]+s?|\p{L}+-?\d[\p{L}\d.-]*|\p{Lu}\p{Ll}+\p{Lu}\p{L}*)\b/gu],
]

/** Wording changes that keep the meaning, applied to both sides before comparing. */
const EQUIVALENT: [RegExp, string][] = [
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\b(?:is|are) able to\b/gi, 'can'],
  [/\b(?:has|have) the ability to\b/gi, 'can'],
  [/\ba (?:large )?(?:number|majority) of\b/gi, 'many'],
  [/\bit is important to note that\b/gi, ''],
]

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
    for (const m of normal(before).matchAll(pattern)) count.set(m[0].toLowerCase(), (count.get(m[0].toLowerCase()) ?? 0) + 1)
    for (const m of normal(after).matchAll(pattern)) count.set(m[0].toLowerCase(), (count.get(m[0].toLowerCase()) ?? 0) - 1)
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
