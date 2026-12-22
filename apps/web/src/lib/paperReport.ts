/** The full analysis as a report (Word, web page, PDF), JSON and CSV. Only what was actually run is reported. */
import type { Analysis } from './analyze'
import type { DoiCheck } from './citations'
import type { Paper } from './paper'
import type { Report } from './report'
import { DETECTOR_STATUS_DETAIL } from './detectorStatus'

export function paperReport(paper: Pick<Paper, 'name' | 'format' | 'sections' | 'words' | 'notes' | 'blocks' | 'latex'>, a: Analysis, dois: DoiCheck[] = [], reviewed = new Set<string>()): Report {
  const count = (category: string) => a.findings.filter((f) => f.category === category).length
  const s = a.similarity
  const analysed = a.sections.filter((x) => x.status === 'analysed').length
  return {
    title: 'VERITY research paper analysis',
    verdict: `${a.findings.length} findings in ${paper.name}`,
    facts: [
      ['Report ID', a.reportId],
      ['Document', `${paper.name} (${paper.format})`],
      ['Document fingerprint (SHA-256 of the analysed text)', a.fingerprint],
      ['Analysis date', a.started.replace('T', ' ').slice(0, 16) + ' UTC'],
      ['Words / sections', `${paper.words} / ${paper.sections.length}`],
      ['Sections assessed for AI-associated signals', `${analysed} of ${a.sections.length}`],
      ['Model versions', a.modelVersions.join(', ') || 'No section was long enough'],
      ['Findings: similarity / writing / grammar / citation', ['similarity', 'writing', 'grammar', 'citation'].map(count).join(' / ')],
      ['Processing', a.unprocessed.length ? `Incomplete: ${a.unprocessed.length} step(s) failed` : 'Complete'],
    ],
    sections: [
      {
        heading: '1. AI-associated writing signals by section',
        paragraphs: [DETECTOR_STATUS_DETAIL, 'These describe the output of a model. They are not a probability of AI use or a judgement about an author. Section results are not combined into one score.'],
        table: {
          head: ['Section', 'Words', 'Sentences', 'Result', 'Uncertainty', 'Indicators'],
          rows: a.sections.map((x) => [x.title, String(x.words), String(x.sentences), x.signal, x.uncertainty, x.indicators.join(' ')]),
        },
      },
      {
        heading: '2. Similarity and sources',
        paragraphs: s.checked
          ? [
              `${s.matchedWords} of ${s.checkedWords} checked words fall in a matching passage. A matching passage is not by itself plagiarism.`,
              s.live ? 'Public sources were searched.' : 'Only the built-in collection was searched.',
              ...s.coverage,
            ]
          : ['Similarity was not checked in this run.'],
        ...(s.sources.length && { table: { head: ['Source', 'Address'], rows: s.sources.map((x) => [x.title, x.url]) } }),
      },
      {
        heading: '3. Citations and references',
        paragraphs: [`Citation style recognised: ${a.citations.style}. ${a.citations.citations} citations, ${a.citations.references.length} references read.`],
        ...(a.citations.issues.length && { table: { head: ['Problem', 'Severity', 'Detail'], rows: a.citations.issues.map((i) => [i.kind, i.severity, i.detail]) } }),
      },
      ...(dois.length
        ? [{ heading: 'DOI verification (Crossref)', table: { head: ['DOI', 'Result', 'Registered title'], rows: dois.map((d) => [d.doi, d.status, d.registeredTitle]) } }]
        : []),
      { heading: '4. Document and LaTeX integrity', paragraphs: paper.notes.length ? paper.notes : ['No structural problems were detected.'] },
      {
        heading: '5. Detailed findings',
        ...(a.findings.length
          ? {
              table: {
                head: ['ID', 'Location', 'Category, severity', 'Excerpt', 'Explanation and evidence', 'Recommended action'],
                rows: a.findings.map((f) => [
                  f.id + (reviewed.has(f.id) ? ' (reviewed)' : ''),
                  [f.section, f.where].filter(Boolean).join(', '),
                  `${f.category}, ${f.severity}`,
                  f.excerpt,
                  `${f.explanation} [${f.evidence}; ${f.confidence}]`,
                  f.action,
                ]),
              },
            }
          : { paragraphs: ['No findings.'] }),
      },
      { heading: '6. Not processed', paragraphs: a.unprocessed.length ? a.unprocessed : ['Every requested step completed.'] },
      { heading: '7. Limitations and responsible use', paragraphs: a.limitations },
    ],
  }
}

export function analysisJson(paper: Paper, a: Analysis, dois: DoiCheck[], reviewed: Set<string>) {
  const findings = a.findings.map((f) => ({ ...f, reviewed: reviewed.has(f.id) }))
  return JSON.stringify({ document: { name: paper.name, format: paper.format, words: paper.words, sections: paper.sections, notes: paper.notes }, ...a, findings, doiChecks: dois }, null, 2)
}

export function findingsCsv(a: Analysis, reviewed: Set<string>) {
  const head = ['id', 'section', 'where', 'category', 'severity', 'excerpt', 'explanation', 'evidence', 'action', 'confidence', 'reviewed']
  // a cell starting with = + - @ would run as a formula in a spreadsheet
  const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`
  const rows = a.findings.map((f) => [f.id, f.section, f.where, f.category, f.severity, f.excerpt, f.explanation, f.evidence, f.action, f.confidence, reviewed.has(f.id) ? 'yes' : 'no'])
  return '\ufeff' + [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')
}

export async function reportPdf(report: Report): Promise<Blob> {
  const [{ default: pdfMake }, fonts] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')])
  const vfs = (fonts as unknown as { default?: Record<string, unknown> }).default ?? fonts
  const table = (head: string[], rows: string[][]) => ({
    table: { headerRows: 1, widths: head.map((_, i) => (head.length === 2 && i === 0 ? 150 : '*')), body: [head.map((h) => ({ text: h, bold: true })), ...rows] },
    fontSize: 8,
    margin: [0, 4, 0, 8],
  })
  const content = [
    { text: 'VERITY', color: '#132450', bold: true, fontSize: 28, margin: [0, 120, 0, 6] },
    { text: report.title, fontSize: 18 },
    { text: report.verdict, fontSize: 12, margin: [0, 8, 0, 24] },
    table(['Measure', 'Value'], report.facts),
    ...report.sections.flatMap((s, i) => [
      { text: s.heading, bold: true, fontSize: 13, margin: [0, 14, 0, 4], ...(i === 0 && { pageBreak: 'before' }) },
      ...(s.paragraphs ?? []).map((text) => ({ text, margin: [0, 2, 0, 4] })),
      ...(s.table ? [table(s.table.head, s.table.rows)] : []),
    ]),
  ]
  const definition = {
    info: { title: report.title },
    pageMargins: [40, 48, 40, 48],
    defaultStyle: { fontSize: 10, lineHeight: 1.25 },
    footer: (page: number, pages: number) => ({ text: `Page ${page} of ${pages}`, alignment: 'center', fontSize: 8 }),
    content,
  }
  const make = pdfMake as unknown as { createPdf: (d: unknown, t?: unknown, f?: unknown, v?: unknown) => { getBlob: (cb: (b: Blob) => void) => void } }
  return new Promise((resolve) => make.createPdf(definition, undefined, undefined, vfs).getBlob(resolve))
}
