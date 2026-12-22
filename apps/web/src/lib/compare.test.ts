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
    findings: [
      ...findings.map(([category, excerpt, block, explanation], i): PaperFinding => ({ id: `F${i}`, section: doc.sections[doc.blocks[block].section].title, where: '', blockId: doc.blocks[block].id, category, severity: 'low', excerpt, explanation: explanation ?? category, evidence: 'kind', action: '', confidence: '' })),
      // as analyze() does: every citation issue is also a finding
      ...checkCitations(doc).issues.map((issue, i): PaperFinding => ({ id: `C${i}`, section: '', where: '', category: 'citation', severity: issue.severity, blockId: issue.blockId ?? '', excerpt: issue.detail, explanation: issue.detail, evidence: issue.kind, action: '', confidence: '' })),
    ],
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
    expect(c.findings.remaining.filter((f) => f.category === 'writing')).toHaveLength(1)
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

// Phase 9: controlled revisions, expectations written before the first run
describe('controlled revisions', () => {
  const D = 'The sensors were placed before the first watering and every reading was positive in the shaded bed.'
  const grammar: [PaperFinding['category'], string, number] = ['grammar', 'resuls', 1]
  const typo = 'The resuls were stable across both beds during the whole of the spring season in our small study.'
  const run = async (before: Parameters<typeof version>, after: Parameters<typeof version>) =>
    compareVersions(await version(...before), await version(...after))

  it('grammar correction', async () => {
    const c = await run([[A, typo, C], [grammar]], [[A, typo.replace('resuls', 'results'), C]])
    expect(c.status).toBe('Verified improvement')
  })
  it('citation correction', async () => {
    const two = ['We follow earlier work [1] and [2].', A, 'References', '[1] A. Author, Rain, 2020. doi:10.1000/a']
    const c = await run([two], [[...two, '[2] B. Writer, Soil, 2021. doi:10.1000/b']])
    expect(c.status).toBe('Verified improvement')
  })
  it('reordered paragraphs alone', async () => {
    const c = await run([[A, B, C]], [[C, A, B]])
    expect(c.status).toBe('No material improvement detected')
    expect(c.meaning).toEqual([])
    expect(c.concerns).toEqual([])
  })
  it('meaning-preserving paraphrase alone', async () => {
    const c = await run([[A, B, C]], [[A, B.replace('each evening', 'every evening'), C]])
    expect(c.status).toBe('No material improvement detected')
  })
  it('intentional semantic change', async () => {
    const c = await run([[A, D, C]], [[A, D.replace('before', 'after'), C]])
    expect(c.status).toBe('Regression detected')
    expect(c.meaning).toHaveLength(1)
  })
  it('introduced citation error', async () => {
    const c = await run([[A, B, C]], [[A, B + ' See [9].', C, 'References', '[1] A. Author, Rain, 2020. doi:10.1000/a']])
    expect(c.status).toBe('Regression detected')
  })
  it('introduced numerical error', async () => {
    const c = await run([[A, B, C]], [[A, B, C.replace('12.5', '21.5')]])
    expect(c.status).toBe('Regression detected')
  })
  it('new source overlap', async () => {
    const c = await run([[A, B]], [[A, B, C], [], { similarity: { checked: true, live: false, matchedWords: 12, checkedWords: 40, sources: [], coverage: [] } }])
    expect(c.status).toBe('Regression detected')
  })
  it('analysis that did not finish', async () => {
    const c = await run([[A, B]], [[A, B, C], [], { unprocessed: ['Similarity check: no answer'] }])
    expect(c.status).toBe('Inconclusive')
  })
  it('a real fix that also changes a claim is only partial', async () => {
    const c = await run([[A, B, D], [wordy]], [[A, fixed, D.replace('positive', 'negative')]])
    expect(c.status).toBe('Partial improvement')
    expect(c.meaning).toHaveLength(1)
  })
})
