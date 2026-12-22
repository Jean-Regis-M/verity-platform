/**
 * Writing profile. Computed and stored only in this browser. Only aggregate
 * numbers and the most frequent terms are kept; the samples are discarded.
 */
import { countWords, splitSentences } from './text'

export interface Profile {
  version: 1
  createdAt: string
  samples: number
  words: number
  metrics: Record<string, number>
  transitions: string[]
  terms: string[]
}

const STOP = new Set(
  'the a an and or but if of to in on for with at by from as is are was were be been being it this that these those i we you he she they them their our your his her its not no can could will would may might must should has have had do does did more most some such than then there here which who what when where how also into over about between after before during through very just only each other one two all any both own same so up out'.split(' '),
)
const TRANSITIONS = ['however', 'therefore', 'for example', 'for instance', 'in addition', 'moreover', 'furthermore', 'as a result', 'in contrast', 'consequently', 'also', 'thus', 'meanwhile', 'instead']

export function measure(text: string): Record<string, number> {
  const sentences = splitSentences(text)
  const lengths = sentences.map((s) => countWords(s.text))
  const words = Math.max(1, countWords(text))
  const mean = lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length)
  const sd = Math.sqrt(lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, lengths.length))
  const per1000 = (re: RegExp) => +(((text.match(re)?.length ?? 0) / words) * 1000).toFixed(1)
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim())
  return {
    'Words per sentence': +mean.toFixed(1),
    'Sentence length variation': +sd.toFixed(1),
    'Words per paragraph': +(words / Math.max(1, paragraphs.length)).toFixed(0),
    'Contractions per 1,000': per1000(/\b\w+['’](?:t|re|ve|ll|d|m)\b/g),
    'First person per 1,000': per1000(/\b(?:I|we|my|our|me|us)\b/g),
    'Commas per 1,000': per1000(/,/g),
    'Semicolons per 1,000': per1000(/;/g),
    'Dashes per 1,000': per1000(/—| – /g),
    'Parentheses per 1,000': per1000(/\(/g),
    'Long words (9+) per 1,000': per1000(/\b[a-zA-Z]{9,}\b/g),
  }
}

export function buildProfile(samples: string[]): Profile {
  const text = samples.join('\n\n')
  const counts = new Map<string, number>()
  for (const word of text.toLowerCase().match(/[a-z][a-z-]{4,}/g) ?? []) {
    if (!STOP.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    samples: samples.length,
    words: countWords(text),
    metrics: measure(text),
    transitions: TRANSITIONS.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(text)),
    terms: [...counts].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([w]) => w),
  }
}

/** Where the current draft differs noticeably from the profile. */
export function compareToProfile(profile: Profile, text: string) {
  const now = measure(text)
  return Object.entries(profile.metrics).flatMap(([name, usual]) => {
    const current = now[name]
    const scale = Math.max(usual, name.includes('1,000') ? 8 : 5)
    return Math.abs(current - usual) / scale > 0.35 ? [{ name, usual, current }] : []
  })
}
