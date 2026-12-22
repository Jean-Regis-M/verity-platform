/** Ten controlled revisions with a known right answer. */
import { describe, expect, it } from 'vitest'
import type { Analysis, PaperFinding } from './analyze'
import { checkCitations } from './citations'
import { compareVersions } from './compare'
import { latexPaper, structure, type Paper } from './paper'
import { snapshot } from './versions'

const A = 'We measured rainfall in two garden beds during spring and compared the readings with handwritten notes [1].'
const B = 'It is important to note that volunteers kept the notes each evening without seeing any sensor values at all.'
const C = 'The sensor improved accuracy by 12.5 percent across the whole season in both of the beds we studied here.'
const LIST = 'References\n\n[1] A. Writer. Garden sensors. 2020.'

type Extra = [PaperFinding['category'], string, number, string?]

async function version(doc: Paper, findings: Extra[] = [], more: Partial<Analysis> = {}) {
  const citations = checkCitations(doc)
  return snapshot(doc, {
    reportId: 'r',
    fingerprint: doc.blocks.map((b) => b.text).join('|'),
    started: '',
    modelVersions: [],
    sections: doc.sections.map((s) => ({ title: s.title, words: 0, sentences: 0, status: 'too short', signal: 'none', uncertainty: '', indicators: [], detectors: '' })),
    findings: [
      ...findings.map(([category, excerpt, block, explanation], i): PaperFinding => ({ id: `F${i}`, section: doc.sections[doc.blocks[block].section].title, where: '', blockId: doc.blocks[block].id, category, severity: 'low', excerpt, explanation: explanation ?? category, evidence: 'kind', action: '', confidence: '' })),
      ...citations.issues.map((issue, i): PaperFinding => ({ id: `C${i}`, section: '', where: '', category: 'citation', severity: issue.severity, blockId: issue.blockId ?? '', excerpt: issue.detail, explanation: issue.detail, evidence: issue.kind, action: '', confidence: '' })),
    ],
    citations,
    similarity: { checked: true, live: false, matchedWords: 0, checkedWords: doc.words, sources: [], coverage: [] },
    limitations: [],
    unprocessed: [],
    ...more,
  }, { grammar: true, similarity: true, live: false })
}

const text = (...paragraphs: string[]) => structure('p.txt', 'Text', [[...paragraphs, LIST].join('\n\n')])
const compare = async (before: Paper, after: Paper, x: Extra[] = [], y: Extra[] = [], more: Partial<Analysis> = {}) => compareVersions(await version(before, x), await version(after, y, more))
const noisy = (c: Awaited<ReturnType<typeof compare>>) => c.concerns.length + c.meaning.length + c.wording.length

describe('controlled revision scenarios', () => {
  it('1 grammar fix: the alert is resolved and nothing is flagged', async () => {
    const bad = B.replace('volunteers kept', 'volunteers keeped')
    const c = await compare(text(A, bad, C), text(A, B, C), [['grammar', 'keeped', 1]])
    expect(c.findings.resolved.map((f) => f.excerpt)).toContain('keeped')
    expect(c.meaning).toHaveLength(0)
    expect(c.status).not.toBe('Regression detected')
  })

  it('2 citation correction: adding the missing reference is an improvement', async () => {
    const missing = structure('p.txt', 'Text', [[A, B.replace('at all.', 'at all [2].'), C, LIST].join('\n\n')])
    const fixedList = structure('p.txt', 'Text', [[A, B.replace('at all.', 'at all [2].'), C, `${LIST}\n[2] B. Author. Volunteer notes. 2021.`].join('\n\n')])
    const c = await compare(missing, fixedList)
    expect(c.measures.find((m) => m.name === 'Citation problems')!.direction).toBe('better')
    expect(['Verified improvement', 'Partial improvement']).toContain(c.status)
  })

  it('3 argument restructuring: moving paragraphs loses nothing', async () => {
    const c = await compare(text(A, B, C), text(C, A, B))
    expect(noisy(c)).toBe(0)
    expect(c.paragraphs).toMatchObject({ removed: 0, added: 0 })
    expect(c.status).toBe('No material improvement detected')
  })

  it('4 clarity improvement: removing filler is verified', async () => {
    const c = await compare(text(A, B, C), text(A, B.replace('It is important to note that volunteers', 'Volunteers'), C), [['writing', 'It is important to note that', 1]])
    expect(c.status).toBe('Verified improvement')
  })

  it('5 meaning-preserving rewrite: no protected change is reported', async () => {
    const c = await compare(text(A, B, C), text(A, B, 'In both of the beds we studied here, the sensor improved accuracy by 12.5 percent across the whole season.'))
    expect(c.meaning).toHaveLength(0)
    expect(c.status).not.toBe('Regression detected')
  })

  it('6 a swapped season, with no protected item, is put up for checking', async () => {
    const c = await compare(text(A, B, C), text(A.replace('during spring', 'during winter'), B, C))
    expect(noisy(c)).toBeGreaterThan(0)
  })

  it('7 removed citation is a regression', async () => {
    const c = await compare(text(A, B, C), text(A.replace(' [1]', ''), B, C))
    expect(c.concerns.join(' ')).toMatch(/Citations in the earlier version/)
    expect(c.status).toBe('Regression detected')
  })

  it('8 modified number is flagged', async () => {
    const c = await compare(text(A, B, C), text(A, B, C.replace('12.5', '21.5')))
    expect(c.concerns.join(' ')).toContain('12.5')
    expect(c.meaning).toHaveLength(1)
    expect(c.status).toBe('Regression detected')
  })

  it('9 modified equation is flagged', async () => {
    const tex = (e: string) => latexPaper('p.tex', [{ name: 'p.tex', source: `\\documentclass{article}\\begin{document}\\section{Method}\n${C}\n\\begin{equation}${e}\\end{equation}\n\\end{document}` }])
    const c = await compare(tex('y = mx + b'), tex('y = mx - b'))
    expect(c.identical).toBe(false)
    expect(c.concerns.join(' ')).toMatch(/Equations or tables/)
  })

  it('10 newly introduced overlap is a regression', async () => {
    const copied = 'Rain gauges placed in open ground collect water that is measured at the same hour every day.'
    const after = text(A, B, C, copied)
    const c = await compare(text(A, B, C), after, [], [['similarity', copied, 3, 'unattributed exact match']], { similarity: { checked: true, live: false, matchedWords: 18, checkedWords: after.words, sources: [], coverage: [] } })
    expect(c.findings.introduced.map((f) => f.category)).toContain('similarity')
    expect(c.status).toBe('Regression detected')
  })
})
