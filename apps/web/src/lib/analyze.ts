/** Section-by-section analysis of a whole document. Failures are recorded per section, never hidden. */
import { api, ApiError, fixOffsets, type DetectionResult, type Finding as ApiFinding, type SimilarityResult } from './api'
import { checkCitations, type CitationReport } from './citations'
import { lint } from './harper'
import { falseAlarm, vocabulary } from './noise'
import { chunks, type Chunk, type Paper } from './paper'
import { countWords, splitSentences } from './text'

export interface PaperFinding {
  id: string
  section: string
  where: string
  blockId: string
  category: 'similarity' | 'writing' | 'grammar' | 'citation'
  severity: 'high' | 'medium' | 'low'
  excerpt: string
  explanation: string
  evidence: string
  action: string
  confidence: string
}
export interface SectionResult {
  title: string
  words: number
  sentences: number
  status: 'analysed' | 'too short' | 'failed'
  signal: string
  uncertainty: string
  indicators: string[]
  detectors: string
}
export interface Analysis {
  reportId: string
  fingerprint: string
  started: string
  modelVersions: string[]
  sections: SectionResult[]
  findings: PaperFinding[]
  citations: CitationReport
  similarity: { checked: boolean; live: boolean; matchedWords: number; checkedWords: number; sources: { title: string; url: string }[]; coverage: string[] }
  limitations: string[]
  unprocessed: string[]
}

export interface Options {
  similarity: boolean
  live: boolean
  grammar: boolean
}

const SIGNAL: Record<string, string> = {
  elevated: 'Elevated AI-associated signal',
  'no-strong-signal': 'Low AI-associated signal',
  mixed: 'Inconclusive',
  insufficient: 'Insufficient text for reliable assessment',
  unsupported: 'Language not supported',
}

export async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** The free server limits requests per minute; wait and try again instead of losing a section. */
async function patiently<T>(run: () => Promise<T>, signal: AbortSignal, waiting: () => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (!(error instanceof ApiError) || !/rate|too many/i.test(error.message) || attempt >= 3) throw error
      waiting()
      await new Promise((resolve) => setTimeout(resolve, 20_000))
      signal.throwIfAborted()
    }
  }
}

const locate = (chunk: Chunk, offset: number) => chunk.spans.find((s) => offset < s.end) ?? chunk.spans[chunk.spans.length - 1]

export async function analysePaper(paper: Paper, options: Options, signal: AbortSignal, progress: (step: string, done: number, total: number) => void): Promise<Analysis> {
  const groups = paper.sections.map((section, i) => ({ section, i, blocks: paper.blocks.filter((b) => b.section === i) }))
  const pieces = chunks(paper)
  const text = paper.blocks.map((b) => b.text).join('\n\n')
  const out: Analysis = {
    reportId: crypto.randomUUID(),
    fingerprint: await sha256(text),
    started: new Date().toISOString(),
    modelVersions: [],
    sections: [],
    findings: [],
    citations: checkCitations(paper),
    similarity: { checked: options.similarity, live: options.live, matchedWords: 0, checkedWords: 0, sources: [], coverage: [] },
    limitations: [
      'AI-associated signals are statistical and cannot show who wrote a text. Formal, technical and non-native writing can raise them.',
      'Only the server’s writing-style detector runs here; the in-browser language-model detectors run on the AI-content detector page.',
      'Similarity covers the sources listed, not the whole web or any private academic database. Overlap is not a finding of plagiarism.',
      'Automated findings need human review.',
    ],
    unprocessed: [],
  }
  const block = new Map(paper.blocks.map((b) => [b.id, b]))
  const add = (f: Omit<PaperFinding, 'id' | 'section' | 'where'>) => {
    const b = block.get(f.blockId)
    out.findings.push({ ...f, id: `F${String(out.findings.length + 1).padStart(3, '0')}`, section: b ? paper.sections[b.section].title : 'Whole document', where: b?.where ?? '' })
  }
  const listSection = (title: string) => /\b(references|bibliography|works cited)\b/i.test(title)
  const total = groups.length + pieces.length
  let done = 0
  const waiting = () => progress('Waiting for the server’s request limit', done, total)

  for (const { section, blocks } of groups) {
    signal.throwIfAborted()
    progress(`Assessing ${section.title}`, done++, total)
    const body = blocks.map((b) => b.text).join('\n\n')
    const row: SectionResult = {
      title: section.title,
      words: countWords(body),
      sentences: splitSentences(body).length,
      status: 'too short',
      signal: SIGNAL.insufficient,
      uncertainty: '',
      indicators: [],
      detectors: '',
    }
    out.sections.push(row)
    if (listSection(section.title)) {
      row.signal = 'Not assessed: reference list'
      continue
    }
    if (row.words < 80) continue
    try {
      // a very long section is assessed in parts and the parts are reported separately, not averaged
      const results: DetectionResult[] = []
      for (const piece of pieces.filter((p) => paper.sections[p.section] === section))
        results.push(await patiently(() => api<DetectionResult>('/v1/ai-detection/check', { text: piece.text }, { signal }), signal, waiting))
      row.status = 'analysed'
      row.signal = [...new Set(results.map((r) => SIGNAL[r.assessment.label] ?? r.assessment.headline))].join(' / ')
      row.uncertainty = results[0].assessment.uncertainty
      row.indicators = [...new Set(results.flatMap((r) => r.assessment.reasons))]
      row.detectors = results[0].detectors.map((d) => `${d.name} ${d.version}`).join(', ')
      for (const r of results) if (!out.modelVersions.includes(r.model_version)) out.modelVersions.push(r.model_version)
    } catch (error) {
      if (signal.aborted) throw error
      row.status = 'failed'
      row.signal = 'Not assessed'
      out.unprocessed.push(`AI-associated signals, ${section.title}: ${(error as Error).message}`)
    }
  }

  let grammar = options.grammar
  const words = vocabulary(text)
  const hidden = new Map<string, number>()
  const alerts = new Map<string, { finding: PaperFinding; times: number }>()
  const seenSources = new Set<string>()
  for (const [n, piece] of pieces.entries()) {
    signal.throwIfAborted()
    const title = paper.sections[piece.section].title
    progress(`Checking ${title} (part ${n + 1} of ${pieces.length})`, done++, total)
    if (listSection(title)) continue

    try {
      const writing = await patiently(() => api<{ findings: ApiFinding[] }>('/v1/writing/analyze', { text: piece.text }, { signal }), signal, waiting)
      for (const f of fixOffsets(piece.text, writing.findings))
        add({ blockId: locate(piece, f.start).id, category: 'writing', severity: f.severity === 'high' ? 'high' : f.severity === 'medium' ? 'medium' : 'low', excerpt: f.passage, explanation: f.problem, evidence: f.kind, action: f.suggestion, confidence: 'rule-based' })
    } catch (error) {
      if (signal.aborted) throw error
      out.unprocessed.push(`Writing review, ${title}: ${(error as Error).message}`)
    }

    if (grammar) {
      try {
        for (const s of await lint(piece.text)) {
          const reason = falseAlarm(s, piece.text, words, paper.format === 'PDF')
          if (reason) {
            hidden.set(reason, (hidden.get(reason) ?? 0) + 1)
            continue
          }
          // the same alert on the same words is one finding, however often it occurs
          const key = `${s.kind}|${s.problem}|${s.message}`
          const same = alerts.get(key)
          if (same) {
            same.times++
            continue
          }
          add({ blockId: locate(piece, s.start).id, category: 'grammar', severity: s.kind === 'Spelling' ? 'medium' : 'low', excerpt: s.problem, explanation: s.message, evidence: `Harper: ${s.kind}`, action: s.replacements.map((r) => r.label).join(', ') || 'Review the wording', confidence: 'rule-based' })
          alerts.set(key, { finding: out.findings[out.findings.length - 1], times: 1 })
        }
      } catch (error) {
        grammar = false
        out.unprocessed.push(`Grammar check: ${(error as Error).message}`)
      }
    }

    if (options.similarity) {
      try {
        const result = await patiently(() => api<SimilarityResult>('/v1/similarity/check', { text: piece.text, live: options.live }, { signal }), signal, waiting)
        out.similarity.checkedWords += countWords(piece.text)
        for (const m of fixOffsets(piece.text, result.matches)) {
          out.similarity.matchedWords += countWords(m.passage)
          add({
            blockId: locate(piece, m.start).id,
            category: 'similarity',
            severity: m.type.startsWith('unattributed') ? 'high' : m.type.startsWith('uncited') || m.type === 'exact-match-cited' ? 'medium' : 'low',
            excerpt: m.passage,
            explanation: `${m.type.replace(/-/g, ' ')}: ${m.explanation}`,
            evidence: `${m.source.title} ${m.source.url} | source text: “${m.source_passage}”`,
            action: m.recommendation,
            confidence: `${m.alignment}, ${Math.round(m.similarity * 100)}% similar`,
          })
          if (!seenSources.has(m.source.key)) {
            seenSources.add(m.source.key)
            out.similarity.sources.push({ title: m.source.title, url: m.source.url })
          }
        }
        const coverage = [
          result.coverage?.statement ?? '',
          ...Object.entries(result.coverage?.providers ?? {}).map(([name, p]) => `${name}: ${p.results} results${p.failed ? ` (search failed: ${p.error})` : ''}`),
        ]
        for (const line of coverage) if (line && !out.similarity.coverage.includes(line)) out.similarity.coverage.push(line)
      } catch (error) {
        if (signal.aborted) throw error
        out.unprocessed.push(`Similarity, ${title}: ${(error as Error).message}`)
      }
    }
  }

  for (const { finding, times } of alerts.values()) if (times > 1) finding.explanation += ` (occurs ${times} times)`
  const hiddenTotal = [...hidden.values()].reduce((n, v) => n + v, 0)
  if (hiddenTotal)
    out.limitations.push(`${hiddenTotal} grammar alerts were hidden as likely false alarms (${[...hidden].map(([reason, n]) => `${reason}: ${n}`).join(', ')}). A real error can be among them.`)
  for (const issue of out.citations.issues) {
    if (issue.kind === 'missing DOI') continue
    add({ blockId: issue.blockId ?? '', category: 'citation', severity: issue.severity, excerpt: '', explanation: issue.detail, evidence: issue.kind, action: 'Check the citation and the reference list', confidence: paper.latex ? 'exact key check' : 'pattern match' })
  }
  progress('Done', total, total)
  return out
}
