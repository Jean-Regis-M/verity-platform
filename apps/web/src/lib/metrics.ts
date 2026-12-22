/**
 * Document measures. Each is computed from checks that actually ran, carries its formula and the places
 * that produced it, and says "not assessed" or "insufficient evidence" instead of showing a default.
 * The writing and coherence scores are rule-based; they have not been validated against human markers.
 * There is deliberately no combined score.
 */
import type { Analysis } from './analyze'
import type { Comparison } from './compare'
import { argumentChecks, contributionLedger } from './ledger'
import type { Paper } from './paper'
import { countWords, splitSentences } from './text'

/** Raise when a formula changes. */
export const METRICS_VERSION = 'metrics-1'

export interface Evidence {
  where: string
  detail: string
}
export interface Metric {
  id: string
  name: string
  value: number | null
  unit: '/100' | '%' | 'passages'
  status: 'assessed' | 'not assessed' | 'insufficient evidence'
  /** why there is no value, or what the value means */
  interpretation: string
  definition: string
  formula: string
  higherIsBetter: boolean
  evidence: Evidence[]
}

const REFERENCE_LIST = /\b(references|bibliography|works cited)\b/i
const LONG_SENTENCE = 40
const STOP = new Set('about above after again against also among because been before being below between both could does doing down during each from further have having here into itself just more most once only other over same should some such than that their them then there these they this those through under until very were what when where which while will with would your figure table section paper results using used based show shows'.split(' '))

const clamp = (n: number) => Math.round(Math.max(0, Math.min(100, n)))
const content = (text: string) => new Set((text.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(?:ies|es|s)$/, '')))
const failed = (a: Analysis, step: string) => a.unprocessed.some((u) => u.startsWith(step))

type Spec = Pick<Metric, 'id' | 'name' | 'unit' | 'definition' | 'formula' | 'higherIsBetter'>
const assessed = (spec: Spec, value: number, interpretation: string, evidence: Evidence[] = []): Metric => ({ ...spec, value, status: 'assessed', interpretation, evidence: evidence.slice(0, 40) })
const none = (spec: Spec, status: 'not assessed' | 'insufficient evidence', why: string): Metric => ({ ...spec, value: null, status, interpretation: why, evidence: [] })

export function proseBlocks(paper: Paper) {
  return paper.blocks.filter((b) => !REFERENCE_LIST.test(paper.sections[b.section].title))
}

function writingQuality(paper: Paper, a: Analysis, grammarRan: boolean): Metric {
  const spec: Spec = {
    id: 'writing-quality',
    name: 'Writing quality',
    unit: '/100',
    higherIsBetter: true,
    definition: 'Rule-based signs of errors and hard-to-read prose. It does not judge ideas, evidence or style for a venue.',
    formula: '100 − min(40, 2 × grammar alerts per 1,000 words) − min(30, 2 × style alerts per 1,000 words) − min(30, % of sentences over 40 words)',
  }
  const prose = proseBlocks(paper)
  const words = prose.reduce((n, b) => n + countWords(b.text), 0)
  if (words < 150) return none(spec, 'insufficient evidence', 'Fewer than 150 words of prose.')
  if (failed(a, 'Writing review')) return none(spec, 'not assessed', 'The writing review did not finish.')
  if (!grammarRan || failed(a, 'Grammar check')) return none(spec, 'not assessed', 'The grammar check was off or did not finish.')
  const sentences = prose.flatMap((b) => splitSentences(b.text).map((s) => ({ ...s, where: b.where })))
  const long = sentences.filter((s) => countWords(s.text) > LONG_SENTENCE)
  const found = a.findings.filter((f) => f.category === 'grammar' || f.category === 'writing')
  const rate = (category: string) => (1000 * found.filter((f) => f.category === category).length) / words
  const longShare = (100 * long.length) / Math.max(sentences.length, 1)
  const value = clamp(100 - Math.min(40, 2 * rate('grammar')) - Math.min(30, 2 * rate('writing')) - Math.min(30, longShare))
  return assessed(spec, value, `${rate('grammar').toFixed(1)} grammar and ${rate('writing').toFixed(1)} style alerts per 1,000 words; ${longShare.toFixed(0)}% long sentences.`, [
    ...long.map((s) => ({ where: s.where, detail: `Long sentence (${countWords(s.text)} words): ${s.text.slice(0, 140)}` })),
    ...found.map((f) => ({ where: f.where || f.section, detail: `${f.category}: ${f.explanation}` })),
  ])
}

function coherence(paper: Paper): Metric {
  const spec: Spec = {
    id: 'argument-coherence',
    name: 'Argument coherence',
    unit: '/100',
    higherIsBetter: true,
    definition: 'Surface signs that claims are stated, supported by sections and connected. It cannot tell whether the reasoning is right.',
    formula: 'Half: share of five argument checks passed. Half: share of neighbouring paragraphs in a section that share a content word.',
  }
  const prose = proseBlocks(paper)
  if (prose.reduce((n, b) => n + countWords(b.text), 0) < 600 || new Set(prose.map((b) => b.section)).size < 3)
    return none(spec, 'insufficient evidence', 'Needs at least 600 words in three recognised sections.')
  const problems = argumentChecks(paper, contributionLedger(paper))
  const checks = ['Section not recognised', 'Contribution not stated', 'Number only in the summary', 'Strong claim to verify', '“Significant” without a statistical test']
  const passed = checks.filter((c) => !problems.some((p) => p.problem === c))
  const long = prose.filter((b) => countWords(b.text) >= 25)
  const pairs = long.slice(1).flatMap((b, i) => (long[i].section === b.section ? [[long[i], b] as const] : []))
  if (pairs.length < 3) return none(spec, 'insufficient evidence', 'Too few neighbouring paragraphs to compare.')
  const broken = pairs.filter(([x, y]) => {
    const earlier = content(x.text)
    return ![...content(y.text)].some((w) => earlier.has(w))
  })
  const value = clamp(50 * (passed.length / checks.length) + 50 * (1 - broken.length / pairs.length))
  return assessed(spec, value, `${passed.length} of ${checks.length} argument checks passed; ${pairs.length - broken.length} of ${pairs.length} paragraph pairs are linked by wording.`, [
    ...problems.filter((p) => checks.includes(p.problem)).map((p) => ({ where: p.problem, detail: p.detail })),
    ...broken.map(([, y]) => ({ where: y.where, detail: `Shares no content word with the paragraph before: ${y.text.slice(0, 120)}` })),
  ])
}

function citationIntegrity(a: Analysis): Metric {
  const spec: Spec = {
    id: 'citation-integrity',
    name: 'Citation integrity',
    unit: '%',
    higherIsBetter: true,
    definition: 'Citations, references and cross-references without a structural problem. It does not check that a source supports the sentence citing it.',
    formula: '1 − problems ÷ (in-text citations + reference entries); missing DOIs are not counted',
  }
  const { citations, references, issues } = a.citations
  if (!citations && !references.length) return none(spec, 'not assessed', 'No citations or reference list were recognised.')
  const problems = issues.filter((i) => i.kind !== 'missing DOI')
  return assessed(spec, clamp(100 * (1 - problems.length / (citations + references.length))), `${problems.length} problems across ${citations} citations and ${references.length} references.`, problems.map((i) => ({ where: i.kind, detail: i.detail })))
}

function structureMetric(paper: Paper): Metric {
  const spec: Spec = {
    id: 'academic-structure',
    name: 'Academic structure',
    unit: '%',
    higherIsBetter: true,
    definition: 'Common parts of a research paper whose headings were recognised. Other fields and venues use other structures.',
    formula: 'recognised parts ÷ 6 (abstract, introduction, method, results, discussion or conclusion, references)',
  }
  if (paper.words < 600) return none(spec, 'insufficient evidence', 'Fewer than 600 words.')
  if (paper.sections.length < 2) return none(spec, 'insufficient evidence', 'No headings were recognised, so structure cannot be read.')
  const parts: [string, RegExp][] = [['abstract', /abstract/], ['introduction', /introduction|background/], ['method', /method|approach|design|materials/], ['results', /result|experiment|evaluation|finding/], ['discussion or conclusion', /discussion|conclu/], ['references', /references|bibliography|works cited/]]
  const titles = paper.sections.map((s) => s.title.toLowerCase())
  const missing = parts.filter(([, p]) => !titles.some((t) => p.test(t)))
  return assessed(spec, clamp((100 * (parts.length - missing.length)) / parts.length), missing.length ? `Not recognised: ${missing.map(([n]) => n).join(', ')}.` : 'All six parts were recognised.', missing.map(([n]) => ({ where: 'Headings', detail: `No ${n} heading was recognised.` })))
}

function similarity(a: Analysis): Metric {
  const spec: Spec = {
    id: 'source-similarity',
    name: 'Source similarity',
    unit: '%',
    higherIsBetter: false,
    definition: 'Checked words in passages that match a source VERITY could reach. A match is not by itself plagiarism, and no match does not show originality.',
    formula: 'words in matching passages ÷ words checked',
  }
  const s = a.similarity
  if (!s.checked) return none(spec, 'not assessed', 'The similarity check was off.')
  if (failed(a, 'Similarity') || !s.checkedWords) return none(spec, 'not assessed', 'The similarity check did not finish.')
  const matches = a.findings.filter((f) => f.category === 'similarity')
  return assessed(spec, Math.min(100, Math.round((1000 * s.matchedWords) / s.checkedWords) / 10), `${s.matchedWords} of ${s.checkedWords} words${s.live ? ', public sources searched' : ', local corpus only'}.`, matches.map((f) => ({ where: f.where || f.section, detail: f.excerpt.slice(0, 140) })))
}

function originality(a: Analysis): Metric {
  const spec: Spec = {
    id: 'originality-evidence',
    name: 'Matches without credit',
    unit: 'passages',
    higherIsBetter: false,
    definition: 'Matching passages with no citation or quotation found beside them. This is evidence for review, not an originality score.',
    formula: 'count of similarity findings classed as unattributed or uncited',
  }
  if (!a.similarity.checked || failed(a, 'Similarity') || !a.similarity.checkedWords) return none(spec, 'not assessed', 'Needs a finished similarity check.')
  const open = a.findings.filter((f) => f.category === 'similarity' && /^(unattributed|uncited)/.test(f.explanation))
  return assessed(spec, open.length, open.length ? 'Read each passage beside its source.' : 'None among the sources searched.', open.map((f) => ({ where: f.where || f.section, detail: f.excerpt.slice(0, 140) })))
}

function readiness(paper: Paper, a: Analysis): Metric {
  const spec: Spec = {
    id: 'ai-readiness',
    name: 'Text open to AI-signal analysis',
    unit: '%',
    higherIsBetter: true,
    definition: 'Share of prose words in sections that were long enough and were analysed. It is not an AI likelihood; that signal is experimental.',
    formula: 'words in analysed sections ÷ words outside the reference list',
  }
  const prose = proseBlocks(paper).reduce((n, b) => n + countWords(b.text), 0)
  if (!prose) return none(spec, 'insufficient evidence', 'No prose was found.')
  const done = a.sections.filter((s) => s.status === 'analysed').reduce((n, s) => n + s.words, 0)
  return assessed(spec, clamp((100 * done) / prose), `${done} of ${prose} words.`, a.sections.filter((s) => s.status !== 'analysed' && !REFERENCE_LIST.test(s.title)).map((s) => ({ where: s.title, detail: s.status === 'failed' ? 'Analysis failed.' : 'Under 80 words.' })))
}

export interface Coverage {
  words: number
  referenceWords: number
  sections: number
  paragraphs: number
  analysedSections: number
  shortSections: string[]
  failedSteps: string[]
  notes: string[]
}

export function coverage(paper: Paper, a: Analysis): Coverage {
  return {
    words: paper.words,
    referenceWords: paper.words - proseBlocks(paper).reduce((n, b) => n + countWords(b.text), 0),
    sections: paper.sections.length,
    paragraphs: paper.blocks.length,
    analysedSections: a.sections.filter((s) => s.status === 'analysed').length,
    shortSections: a.sections.filter((s) => s.status === 'too short' && !REFERENCE_LIST.test(s.title)).map((s) => s.title),
    failedSteps: a.unprocessed,
    notes: paper.notes,
  }
}

function completeness(a: Analysis): Metric {
  const spec: Spec = {
    id: 'document-completeness',
    name: 'Checks completed',
    unit: '%',
    higherIsBetter: true,
    definition: 'Sections whose checks finished, out of the sections read from the file. Content the file reader could not extract is not visible here.',
    formula: '1 − failed steps ÷ (sections × checks requested)',
  }
  if (!a.sections.length) return none(spec, 'insufficient evidence', 'No sections.')
  const requested = a.sections.length * (2 + Number(a.similarity.checked))
  return assessed(spec, clamp(100 * (1 - a.unprocessed.length / requested)), a.unprocessed.length ? `${a.unprocessed.length} steps did not finish.` : 'Every requested step finished.', a.unprocessed.map((u) => ({ where: 'Unfinished', detail: u })))
}

function progress(a: Analysis, reviewed: Set<string>): Metric {
  const spec: Spec = {
    id: 'verification-progress',
    name: 'Findings reviewed',
    unit: '%',
    higherIsBetter: true,
    definition: 'Findings you marked as reviewed. Reviewing a finding does not fix it.',
    formula: 'reviewed findings ÷ all findings',
  }
  if (!a.findings.length) return none(spec, 'not assessed', 'There are no findings to review.')
  const done = a.findings.filter((f) => reviewed.has(f.id)).length
  return assessed(spec, clamp((100 * done) / a.findings.length), `${done} of ${a.findings.length} reviewed.`)
}

function preservation(comparison?: Comparison): Metric {
  const spec: Spec = {
    id: 'semantic-preservation',
    name: 'Meaning checks passed',
    unit: '%',
    higherIsBetter: true,
    definition: 'Revised paragraphs in which numbers, negations, citations and similar protected items did not change. Word-level checks cannot prove the meaning held.',
    formula: '1 − paragraphs with a protected change ÷ revised paragraphs',
  }
  if (!comparison) return none(spec, 'not assessed', 'Needs an earlier saved version to compare with.')
  const revised = comparison.paragraphs.revised
  if (!revised) return none(spec, 'not assessed', 'No paragraph was revised.')
  return assessed(spec, clamp(100 * (1 - comparison.meaning.length / revised)), `${comparison.meaning.length} of ${revised} revised paragraphs need a check.`, comparison.meaning.map((m) => ({ where: m.where, detail: m.changes })))
}

export function documentMetrics(paper: Paper, a: Analysis, options: { grammar: boolean }, reviewed = new Set<string>(), comparison?: Comparison): Metric[] {
  return [writingQuality(paper, a, options.grammar), coherence(paper), citationIntegrity(a), preservation(comparison), structureMetric(paper), similarity(a), originality(a), readiness(paper, a), completeness(a), progress(a, reviewed)]
}

export const shown = (m: Metric) => (m.value === null ? (m.status === 'not assessed' ? 'Not assessed' : 'Insufficient evidence') : m.unit === 'passages' ? String(m.value) : `${m.value}${m.unit}`)

export interface Change {
  name: string
  points: number
  regression: boolean
}

/** Differences in points for measures assessed in both. A change of under 2 points is ignored. */
export function metricChanges(before: Metric[], after: Metric[]): Change[] {
  return after.flatMap((m) => {
    const was = before.find((x) => x.id === m.id)?.value
    if (was === null || was === undefined || m.value === null || m.id === 'verification-progress') return []
    const points = Math.round((m.value - was) * 10) / 10
    if (Math.abs(points) < (m.unit === 'passages' ? 1 : 2)) return []
    return [{ name: m.name, points, regression: m.higherIsBetter ? points < 0 : points > 0 }]
  })
}
