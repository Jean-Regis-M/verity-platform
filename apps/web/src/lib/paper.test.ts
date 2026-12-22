import { describe, expect, it } from 'vitest'
import { checkCitations, findDoi } from './citations'
import { escapeReplacement, paragraphs, parseBib, parseLatex, rewriteLatex, toSourceEdit } from './latex'
import { findingsCsv } from './paperReport'
import { argumentChecks, contributionLedger } from './ledger'
import { chunks, latexPaper, readZip, structure } from './paper'
import { protectedChanges, sentenceAround } from './preservation'
import { revisedSources } from './revise'
import type { Edit } from './text'

const SOURCE = String.raw`\documentclass{article}
\newcommand{\R}{the the macro}
\begin{document}
\section{The the Method}
We show that the the model fits $the the x$ and \cite{the the}. % the the comment

\begin{align}
the the &= 1 \label{eq:a}
\end{align}
\begin{theorem} the the theorem \end{theorem}
\begin{verbatim}
the the code
\end{verbatim}
\textbf{We use the the data} from Equation~\eqref{eq:a} and Table~\ref{tab:none}.
\end{document}`

const edit = (start: number, end: number, replacement: string): Edit => ({ id: `${start}`, start, end, original: '', replacement, category: '', rule: '', message: '', confidence: '' })

/** Edits for every "the the" found in the text sent for rewriting, mapped back to the source. */
function dedupe(source: string) {
  const doc = parseLatex(source)
  const edits = paragraphs(doc).flatMap((p) => [...p.text.matchAll(/the the /g)].map((m) => toSourceEdit(p, edit(m.index, m.index + 4, ''))).filter((e) => e !== null))
  return { doc, result: rewriteLatex(doc, edits) }
}

describe('LaTeX protection', () => {
  it('changes prose and leaves maths, commands, comments and environments byte-identical', () => {
    const { doc, result } = dedupe(SOURCE)
    expect(doc.problems).toEqual([])
    expect(result.safe).toBe(true)
    expect(result.applied).toHaveLength(2)
    expect(result.source).toBe(SOURCE.replace('We show that the the model', 'We show that the model').replace('We use the the data', 'We use the data'))
  })

  it('refuses edits that reach into protected syntax or add commands', () => {
    const doc = parseLatex(SOURCE)
    const maths = SOURCE.indexOf('$the')
    expect(rewriteLatex(doc, [edit(maths - 3, maths + 3, 'x')]).source).toBe(SOURCE)
    const word = SOURCE.indexOf('model')
    expect(rewriteLatex(doc, [edit(word, word + 5, '\\input{secret}')]).source).toBe(SOURCE)
    expect(escapeReplacement('50% & more')).toBe('50\\% \\& more')
  })

  it('escapes special characters and never accepts a backslash that could undo the escaping', () => {
    expect(escapeReplacement('#1_a 100% 😀')).toBe('\\#1\\_a 100\\% 😀')
    for (const text of ['\\', '\\%', 'a\\\\% b', '{', '}', '$', '^', '~']) expect(escapeReplacement(text)).toBeNull()
  })

  it('reports broken structure', () => {
    expect(parseLatex('text } more').problems.join()).toContain('Unmatched }')
    expect(parseLatex('\\textbf{open').problems.join()).toContain('not closed')
    expect(parseLatex('value $x').problems.join()).toContain('Maths')
    expect(parseLatex('\\begin{itemize} \\item a \\end{enumerate}').problems.join()).toContain('does not match')
  })

  it('counts protected items and finds headings', () => {
    const doc = parseLatex(SOURCE)
    expect(doc.citeKeys).toEqual(['the the'])
    expect(doc.refs).toEqual(['eq:a', 'tab:none'])
    expect(doc.equations).toBe(1)
    expect(doc.headings.map((h) => h.title)).toEqual(['The the Method'])
  })
})

describe('whole documents', () => {
  it('recognises sections and keeps locations', () => {
    const paper = structure('a.txt', 'Text', ['Abstract\nWe study things.\n\n1. Introduction\nFirst line\ncontinues here.\n\nReferences\n[1] A. Author. A title. 2020.'])
    expect(paper.sections.map((s) => s.title)).toEqual(['Abstract', '1. Introduction', 'References'])
    expect(paper.blocks[1]).toMatchObject({ text: 'First line continues here.', where: 'line 5' })
  })

  it('splits long documents without losing a character of any paragraph', () => {
    const long = Array.from({ length: 300 }, (_, i) => `Paragraph ${i} ${'word '.repeat(60)}end.`).join('\n\n')
    const paper = structure('long.txt', 'Text', [long])
    const pieces = chunks(paper, 5000)
    expect(pieces.every((p) => p.text.length <= 5000)).toBe(true)
    expect(pieces.flatMap((p) => p.spans.map((s) => p.text.slice(s.start, s.end))).join('')).toBe(paper.blocks.map((b) => b.text).join(''))
  })

  it('checks numbered citations against the reference list', () => {
    const paper = structure('a.txt', 'Text', ['Introduction\nShown before [1, 3].\n\nReferences\n[1] A. One. Title. doi:10.1000/abc.\n[2] B. Two. Title.'])
    const report = checkCitations(paper)
    expect(report.style).toBe('numbered')
    expect(report.issues.map((i) => i.detail).join(' ')).toContain('[3] is cited')
    expect(report.issues.some((i) => i.kind === 'uncited reference' && i.detail.includes('[2]'))).toBe(true)
    expect(findDoi('see https://doi.org/10.1000/abc.')).toBe('10.1000/abc')
  })

  it('does not read an appendix as part of the reference list', () => {
    const paper = structure('a.txt', 'Text', ['References\nA. Author. Title, 2020.\n\nA ADDITIONAL RESULTS\nMore text here.'])
    expect(paper.sections.map((s) => s.title)).toEqual(['References', 'A ADDITIONAL RESULTS'])
  })

  it('rejoins reference entries that page layout split apart', () => {
    const text = 'Introduction\nAs shown (Smith et al., 2020; Jones, 2021).\n\nReferences\nA. Smith and B. Lee. A study of\n\ngardens and weather. In Proceedings, 2020.\n\nC. Jones. Another title. Journal, 2021.'
    const report = checkCitations(structure('a.pdf', 'Text', [text]))
    expect(report.references).toHaveLength(2)
    expect(report.issues.filter((i) => i.kind !== 'missing DOI')).toEqual([])
  })

  it('checks LaTeX keys and labels against the bibliography', () => {
    const bib = '@article{used, title={A {Nested} Title}, doi={10.1/x}}\n@book{unused, title="Other"}'
    const paper = latexPaper('p.tex', [{ name: 'p.tex', source: SOURCE.replace('\\cite{the the}', '\\cite{used,gone}') }], bib)
    const details = checkCitations(paper).issues.map((i) => i.detail).join(' ')
    expect(details).toContain('\\cite{gone} has no entry')
    expect(details).toContain('"unused" is never cited')
    expect(details).toContain('\\ref{tab:none}')
    expect(parseBib(bib)[0].doi).toBe('10.1/x')
  })

  it('reads a multi-file LaTeX project in order and rejects unsafe paths', async () => {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    zip.file('main.tex', '\\documentclass{article}\\begin{document}\\input{parts/two}\\end{document}')
    zip.file('parts/two.tex', '\\section{Two}\nText of the second file is here.')
    const read = await readZip(await zip.generateAsync({ type: 'arraybuffer' }))
    expect(read.files.map((f) => f.name)).toEqual(['main.tex', 'parts/two.tex'])
    const bomb = new JSZip()
    bomb.file('main.tex', 'a'.repeat(26 * 1024 * 1024))
    await expect(readZip(await bomb.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }))).rejects.toThrow('25 MB')
  })

  it('does not let a CSV cell run as a formula', () => {
    const finding = { id: 'F001', section: '=HYPERLINK("x")', where: '', blockId: '', category: 'writing' as const, severity: 'low' as const, excerpt: 'a "quote"', explanation: '', evidence: '', action: '', confidence: '' }
    const csv = findingsCsv({ findings: [finding] } as never, new Set())
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).toContain('"a ""quote"""')
  })
})

describe('preservation lock', () => {
  const kinds = (a: string, b: string) => protectedChanges(a, b).map((v) => v.kind)
  it.each([
    ['Accuracy rose by 12.5% in 3 runs.', 'Accuracy rose by 12% in 3 runs.', 'number or unit'],
    ['The drug may reduce pain.', 'The drug reduces pain.', 'certainty'],
    ['Smoking is associated with harm.', 'Smoking causes harm.', 'cause or association'],
    ['The effect was not observed.', 'The effect was observed.', 'negation'],
    ['Some models failed.', 'Models failed.', 'scope'],
    ['We used BERT (Lee, 2020).', 'We used a model.', 'citation'],
  ])('blocks %s -> %s', (before, after, kind) => expect(kinds(before, after)).toContain(kind))

  it('allows rewording that keeps the claim', () => {
    expect(kinds('In order to test it, the model is able to run.', 'To test it, the model can run.')).toEqual([])
    expect(kinds('We utilise the data.', 'We use the data.')).toEqual([])
  })

  it('takes the sentence around a change', () => {
    const text = 'First one. We utilise data. Last one.'
    const at = text.indexOf('utilise')
    expect(sentenceAround(text, at, at + 7, 'use')).toEqual(['We utilise data.', 'We use data.'])
  })
})

describe('contribution ledger', () => {
  const paper = structure('a.txt', 'Text', ['Abstract\nWe propose a garden sensor that guarantees accuracy of 97.3% in the field.\n\nResults\nWe find that the sensor works in most beds of the garden.'])
  it('records announced claims with their numbers', () => {
    const claims = contributionLedger(paper)
    expect(claims.map((c) => c.kind)).toEqual(['contribution', 'result'])
    expect(claims[0].numbers).toEqual(['97.3%'])
    const problems = argumentChecks(paper, claims).map((c) => c.problem)
    expect(problems).toContain('Number only in the summary')
    expect(problems).toContain('Strong claim to verify')
  })

  it('writes accepted changes back into LaTeX source', () => {
    const tex = latexPaper('p.tex', [{ name: 'p.tex', source: '\\section{A}\nWe utilise the sensor with $x=1$ in the garden.' }])
    const block = tex.blocks[0]
    const start = block.text.indexOf('utilise')
    const edit = { id: 'e', start, end: start + 7, original: 'utilise', replacement: 'use', category: '', rule: '', message: '', confidence: '' }
    const [file] = revisedSources(tex, [{ edit, blockId: block.id, before: '', after: '', blocked: '' }])
    expect(file.source).toBe('\\section{A}\nWe use the sensor with $x=1$ in the garden.')
  })
})
