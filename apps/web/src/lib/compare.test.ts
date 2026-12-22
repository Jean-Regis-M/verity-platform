import { describe, expect, it } from 'vitest'
import type { Analysis, PaperFinding } from './analyze'
import { checkCitations } from './citations'
import { compareVersions } from './compare'
import { latexPaper, structure, type Paper } from './paper'
import { snapshot } from './versions'

const A = 'We measured rainfall in two garden beds during spring and compared the readings with handwritten notes [1].'
const B = 'It is important to note that volunteers kept the notes each evening without seeing any sensor values at all.'
const C = 'The sensor improved accuracy by 12.5 percent across the whole season in both of the beds we studied here.'

async function version(paragraphs: string[], findings: [PaperFinding['category'], string, number, string?][] = [], more: Partial<Analysis> = {}, paper?: Paper) {
  const doc = paper ?? structure('p.txt', 'Text', [paragraphs.join('\n\n')])
  const analysis: Analysis = {
    reportId: 'r',
    fingerprint: doc.blocks.map((b) => b.text).join('|'),
    started: '',
    modelVersions: [],
    sections: doc.sections.map((s) => ({ title: s.title, words: 0, sentences: 0, status: 'too short', signal: 'none', uncertainty: '', indicators: [], detectors: '' })),
    findings: findings.map(([category, excerpt, block, explanation], i) => ({ id: `F${i}`, section: doc.sections[doc.blocks[block].section].title, where: '', blockId: doc.blocks[block].id, category, severity: 'low', excerpt, explanation: explanation ?? category, evidence: 'kind', action: '', confidence: '' })),
    citations: checkCitations(doc),
    similarity: { checked: true, live: false, matchedWords: 0, checkedWords: doc.words, sources: [], coverage: [] },
    limitations: [],
    unprocessed: [],
    ...more,
  }
  return snapshot(doc, analysis, { grammar: true, similarity: true, live: false })
}

const wordy: [PaperFinding['category'], string, number] = ['writing', 'It is important to note that', 1]
const fixed = B.replace('It is important to note that volunteers', 'Volunteers')

describe('revision verification', () => {
  it('verifies a fix that keeps every claim', async () => {
    const c = compareVersions(await version([A, B, C], [wordy]), await version([A, fixed, C]))
    expect(c.status).toBe('Verified improvement')
    expect(c.findings.resolved).toHaveLength(1)
    expect(c.meaning).toEqual([])
    expect(c.paragraphs).toEqual({ unchanged: 2, revised: 1, removed: 0, added: 0 })
  })

  it('reports identical versions as no improvement', async () => {
    const c = compareVersions(await version([A, B], [wordy]), await version([A, B], [wordy]))
    expect(c.identical).toBe(true)
    expect(c.status).toBe('No material improvement detected')
    expect(c.findings.remaining).toHaveLength(1)
  })

  it('does not verify a gain that came from deleting the passage', async () => {
    const c = compareVersions(await version([A, B, C], [wordy]), await version([A, C]))
    expect(c.status).toBe('Partial improvement')
    expect(c.findings.removed).toHaveLength(1)
    expect(c.findings.resolved).toHaveLength(0)
  })

  it('flags a changed number and a lost citation', async () => {
    const c = compareVersions(await version([A, B, C], [wordy]), await version([A.replace(' [1]', ''), fixed, C.replace('12.5', '21.5')]))
    expect(c.status).toBe('Partial improvement')
    expect(c.concerns.join(' ')).toMatch(/Citations.*\[1\]/)
    expect(c.concerns.join(' ')).toContain('12.5')
    expect(c.meaning.map((m) => m.changes).join(' ')).toContain('21.5')
  })

  it('does not reward rewording a matched passage without attribution', async () => {
    const before = await version([A, C], [['similarity', C, 1, 'unattributed close paraphrase']])
    before.analysis.similarity.matchedWords = 20
    const after = await version([A, 'Across the whole season the sensor improved accuracy by 12.5 percent in both beds that we studied.'])
    const c = compareVersions(before, after)
    expect(c.concerns.join(' ')).toContain('without adding a citation')
    expect(c.status).toBe('Partial improvement')
    expect(c.findings.resolved).toHaveLength(0)
  })

  it('detects a regression, and says when files are unrelated or checks failed', async () => {
    const good = await version([A, B])
    expect(compareVersions(good, await version([A, `${B} And the the end.`], [['grammar', 'the the', 1]])).status).toBe('Regression detected')
    expect(compareVersions(good, await version(['Completely different words about submarine engineering and nothing else whatsoever today.'])).status).toBe('Inconclusive')
    const failedRun = await version([A, `${B} More was added here.`], [], { unprocessed: ['Writing review, Opening: offline'] })
    expect(compareVersions(good, failedRun).measures.find((m) => m.name.startsWith('Writing'))?.direction).toBe('not comparable')
  })

  it('notices a changed equation in LaTeX although the prose is the same', async () => {
    const tex = (e: string) => latexPaper('a.tex', [{ name: 'a.tex', source: `\\section{Method}\n${A.replace(' [1]', '')} We use $${e}$ here.\n` }])
    const [x, y] = [await version([], [], {}, tex('y = 2x')), await version([], [], {}, tex('y = 3x'))]
    expect(x.fingerprint).not.toBe(y.fingerprint)
    expect(compareVersions(x, y).concerns.join(' ')).toContain('y = 2x')
  })
})
