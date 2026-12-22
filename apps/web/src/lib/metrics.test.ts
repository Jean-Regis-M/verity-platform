import { describe, expect, it } from 'vitest'
import type { Analysis, PaperFinding } from './analyze'
import { checkCitations } from './citations'
import { coverage, documentMetrics, metricChanges, shown } from './metrics'
import { chunks, structure, type Paper } from './paper'

function analysed(paper: Paper, more: Partial<Analysis> = {}): Analysis {
  return {
    reportId: 'r',
    fingerprint: '',
    started: '2026-12-22T00:00:00Z',
    modelVersions: [],
    sections: paper.sections.map((s, i) => ({ title: s.title, words: paper.blocks.filter((b) => b.section === i).reduce((n, b) => n + b.text.split(' ').length, 0), sentences: 1, status: 'analysed', signal: '', uncertainty: '', indicators: [], detectors: '' })),
    findings: [],
    citations: checkCitations(paper),
    similarity: { checked: true, live: false, matchedWords: 0, checkedWords: paper.words, sources: [], coverage: [] },
    limitations: [],
    unprocessed: [],
    ...more,
  }
}

const sentence = 'The rainfall sensor recorded readings in the garden bed during the season. '
const paragraph = sentence.repeat(6).trim()
const full = () => structure('p.txt', 'Text', [['Abstract', 'We present a study of rainfall sensors. ' + paragraph, 'Introduction', paragraph, paragraph, 'Methods', paragraph, paragraph, 'Results', paragraph, paragraph, 'Limitations', paragraph, 'Conclusion', paragraph].join('\n\n')])
const get = (paper: Paper, a: Analysis, id: string, grammar = true) => documentMetrics(paper, a, { grammar }).find((m) => m.id === id)!
const finding = (category: PaperFinding['category'], explanation: string): PaperFinding => ({ id: explanation, section: '', where: 'line 1', blockId: '', category, severity: 'low', excerpt: 'x', explanation, evidence: '', action: '', confidence: '' })

describe('document measures', () => {
  it('shows no number without enough text or a finished check', () => {
    const short = structure('s.txt', 'Text', ['Too short to measure.'])
    for (const id of ['writing-quality', 'argument-coherence', 'academic-structure', 'citation-integrity', 'semantic-preservation', 'verification-progress'])
      expect(get(short, analysed(short), id).value, id).toBeNull()
    const paper = full()
    expect(shown(get(paper, analysed(paper), 'writing-quality', false))).toBe('Not assessed')
    expect(get(paper, analysed(paper, { unprocessed: ['Writing review, Methods: server down'] }), 'writing-quality').value).toBeNull()
    expect(get(paper, analysed(paper, { unprocessed: ['Similarity, Methods: server down'] }), 'source-similarity').value).toBeNull()
  })

  it('computes the published formulas', () => {
    const paper = full()
    expect(get(paper, analysed(paper), 'writing-quality').value).toBe(100)
    const grammar = Array.from({ length: 5 }, (_, i) => finding('grammar', `g${i}`))
    const expected = Math.round(100 - Math.min(40, (2 * 5000) / paper.words))
    expect(get(paper, analysed(paper, { findings: grammar }), 'writing-quality').value).toBe(expected)
    expect(get(paper, analysed(paper), 'argument-coherence').value).toBe(100)
    // introduction, method, results, conclusion and abstract are present; references are not
    expect(get(paper, analysed(paper), 'academic-structure').value).toBe(83)
    const a = analysed(paper, { similarity: { checked: true, live: false, matchedWords: 50, checkedWords: 200, sources: [], coverage: [] }, findings: [finding('similarity', 'unattributed exact match'), finding('similarity', 'exact match cited')] })
    expect(get(paper, a, 'source-similarity').value).toBe(25)
    expect(get(paper, a, 'originality-evidence').value).toBe(1)
  })

  it('points to where a coherence problem is', () => {
    const paper = structure('p.txt', 'Text', [['Introduction', paragraph, 'Violins require careful tuning before every evening performance because wooden instruments respond quickly whenever humidity changes inside concert halls, and orchestras therefore rehearse early in the afternoon.', 'Methods', paragraph, paragraph, 'Results', paragraph, paragraph, paragraph, paragraph, paragraph].join('\n\n')])
    const m = get(paper, analysed(paper), 'argument-coherence')
    expect(m.value).toBeLessThan(100)
    expect(m.evidence.some((e) => e.detail.includes('Violins') && e.where)).toBe(true)
  })

  it('reports change in points and calls a fall a regression', () => {
    const paper = full()
    const before = documentMetrics(paper, analysed(paper), { grammar: true })
    const after = documentMetrics(paper, analysed(paper, { similarity: { checked: true, live: false, matchedWords: 100, checkedWords: 1000, sources: [], coverage: [] } }), { grammar: true })
    expect(metricChanges(before, after)).toEqual([{ name: 'Source similarity', points: 10, regression: true }])
  })

  it('keeps every word of a thesis-length document across the pieces sent for analysis', () => {
    const chapters = Array.from({ length: 12 }, (_, c) => [`## Chapter ${c + 1}`, ...Array.from({ length: 60 }, (_, p) => `Paragraph ${p} of chapter ${c}. ${paragraph}`)].join('\n\n'))
    const paper = structure('thesis.md', 'Markdown', [chapters.join('\n\n')])
    expect(paper.words).toBeGreaterThan(50_000)
    const pieces = chunks(paper)
    const rebuilt = new Map<string, string>()
    for (const piece of pieces) {
      expect(piece.text.length).toBeLessThanOrEqual(38_000)
      for (const span of piece.spans) rebuilt.set(span.id, (rebuilt.get(span.id) ?? '') + piece.text.slice(span.start, span.end))
    }
    expect(paper.blocks.every((b) => rebuilt.get(b.id) === b.text)).toBe(true)
    expect(rebuilt.size).toBe(paper.blocks.length)
    const report = coverage(paper, analysed(paper))
    expect(report).toMatchObject({ words: paper.words, referenceWords: 0, sections: 12, paragraphs: 720, shortSections: [], failedSteps: [] })
  })
})
