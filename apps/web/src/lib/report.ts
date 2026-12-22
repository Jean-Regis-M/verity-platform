/** Downloadable reports. One description of a report is rendered to Word, HTML or print (PDF). */
import benchmarks from '../../../../data/benchmarks/detection_results.json'
import { DETECTOR_STATUS, DETECTOR_STATUS_DETAIL, STRENGTH } from './detectorStatus'
import type { DetectionResult, SimilarityResult } from './api'

export interface Section {
  heading: string
  paragraphs?: string[]
  table?: { head: string[]; rows: string[][] }
}
export interface Report {
  title: string
  verdict: string
  facts: [string, string][]
  sections: Section[]
}

const percent = (value: number) => `${(value * 100).toFixed(1)}%`
const stamp = () => new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
const paragraphsOf = (text: string) => text.split(/\n{2,}/).filter((p) => p.trim())

export function detectionReport(result: DetectionResult & { text: string }, names: Record<string, string>): Report {
  const a = result.assessment
  const measured = benchmarks.test.ensemble
  return {
    title: 'AI-content analysis report',
    verdict: a.headline,
    facts: [
      ['Generated', stamp()],
      ['Words analysed', String(result.words)],
      ['Model status', DETECTOR_STATUS],
      ['Signal strength', STRENGTH[a.label] ?? 'Not assessed'],
      ['Uncalibrated model score (0 to 1)', a.score === null ? 'Not given' : a.score.toFixed(2)],
      ['Disagreement between detectors', a.disagreement.toFixed(2)],
      ['Uncertainty', a.uncertainty],
      ['Model version', result.model_version],
    ],
    sections: [
      {
        heading: 'How to read this',
        paragraphs: [
          DETECTOR_STATUS_DETAIL,
          'This report gives statistical signals. It is not a probability that anyone used AI, and it is not proof of authorship or misconduct.',
          ...a.reasons,
        ],
      },
      {
        heading: 'Detectors',
        table: {
          head: ['Detector', 'Uncalibrated score', 'Raw score', 'Validation AUROC', 'Version'],
          rows: result.detectors.map((d) => [
            names[d.name] ?? d.name,
            d.error || (d.calibrated?.toFixed(2) ?? ''),
            String(d.raw_score ?? ''),
            d.measured.auroc?.toFixed(3) ?? '',
            d.version,
          ]),
        },
      },
      ...result.detectors
        .filter((d) => d.explanation.signals?.length)
        .map((d) => ({
          heading: `Strongest signals: ${names[d.name] ?? d.name}`,
          table: { head: ['Feature', 'Pushes towards', 'Strength'], rows: d.explanation.signals!.map((s) => [s.feature, s.pushes_towards, String(s.strength)]) },
        })),
      ...(result.sections.length > 1
        ? [{
            heading: 'By paragraph (writing-style statistics only)',
            table: { head: ['Signal', 'Paragraph begins'], rows: result.sections.map((s) => [s.stylometry.toFixed(2), result.text.slice(s.start, s.start + 140)]) },
          }]
        : []),
      {
        heading: 'Measured error rates of the full three-detector ensemble',
        paragraphs: [
          `On ${measured.n} held-out test texts (${benchmarks.generated_at.slice(0, 10)}): AUROC ${measured.auroc.toFixed(3)}; human texts wrongly labelled "elevated": ${percent(measured['false_positive_rate@elevated'])}; AI texts labelled "elevated": ${percent(measured['detection_rate@elevated'])}.`,
        ],
      },
      { heading: 'Limitations', paragraphs: result.limitations },
      { heading: 'Text analysed', paragraphs: paragraphsOf(result.text) },
    ],
  }
}

export function similarityReport(result: SimilarityResult & { text: string }, labels: Record<string, { label: string }>): Report {
  const s = result.summary
  const needs = s.needs_attention_percent
  return {
    title: 'Plagiarism and similarity report',
    verdict: result.matches.length ? `${s.textual_overlap_percent}% of the text overlaps the sources checked` : 'No matching passages in the sources checked',
    facts: [
      ['Generated', stamp()],
      ['Textual overlap', `${s.textual_overlap_percent}%`],
      ['Paraphrase candidates', `${s.paraphrase_candidate_percent}%`],
      ['Needs attention', `${needs}%`],
      ['Sources matched / compared', `${s.sources_matched} / ${s.sources_compared}`],
    ],
    sections: [
      {
        heading: 'What was checked',
        paragraphs: [
          result.coverage?.statement ?? '',
          `Built-in corpus: ${result.coverage?.indexed_corpus_documents ?? 0} documents.`,
          ...Object.entries(result.coverage?.providers ?? {}).map(([name, p]) => `${name}: ${p.results} results${p.failed ? ` (search failed: ${p.error})` : ''}.`),
        ],
      },
      ...result.matches.map((m, i) => ({
        heading: `Match ${i + 1}: ${labels[m.type]?.label ?? m.type}`,
        paragraphs: [`${m.explanation} ${m.recommendation}`],
        table: {
          head: ['Item', 'Detail'],
          rows: [
            ['Your text', m.passage],
            ['Source text', m.source_passage],
            ['Source', m.source.title],
            ['Author', m.source.author],
            ['Published', m.source.published],
            ['Address', m.source.url],
            ['Comparison', `${m.alignment}, ${Math.round(m.similarity * 100)}% similar, ${m.matched_tokens} words`],
          ].filter((row) => row[1]),
        },
      })),
      { heading: 'Text checked', paragraphs: paragraphsOf(result.text) },
    ],
  }
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function reportHtml(report: Report) {
  const table = (t: NonNullable<Section['table']>) =>
    `<table><tr>${t.head.map((h) => `<th>${escape(h)}</th>`).join('')}</tr>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</table>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(report.title)}</title><style>
body{font:11pt/1.55 Georgia,serif;color:#141b2e;max-width:46rem;margin:2rem auto;padding:0 1.5rem}
header{border-bottom:3px solid #132450;padding-bottom:.6rem}header p{margin:0;color:#4f586c;font:9pt system-ui,sans-serif}
h1{font-size:19pt;margin:.2rem 0}h2{font-size:13pt;margin:1.4rem 0 .4rem;break-after:avoid}.verdict{font-size:14pt;font-weight:bold}
table{border-collapse:collapse;width:100%;font:9pt/1.45 system-ui,sans-serif}th,td{border:1px solid #d5d9e3;padding:.3rem .45rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eceef3}
p{margin:.4rem 0;white-space:pre-wrap}</style></head><body>
<header><p>Verity, writing and originality</p><h1>${escape(report.title)}</h1></header>
<p class="verdict">${escape(report.verdict)}</p>
${table({ head: ['Measure', 'Value'], rows: report.facts })}
${report.sections.map((s) => `<h2>${escape(s.heading)}</h2>${(s.paragraphs ?? []).map((p) => `<p>${escape(p)}</p>`).join('')}${s.table ? table(s.table) : ''}`).join('\n')}
</body></html>`
}

export function download(blob: Blob, filename: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export async function reportDocx(report: Report): Promise<Blob> {
  const docx = await import('docx')
  const table = (t: NonNullable<Section['table']>) =>
    new docx.Table({
      width: { size: 100, type: docx.WidthType.PERCENTAGE },
      rows: [t.head, ...t.rows].map(
        (row, i) =>
          new docx.TableRow({
            tableHeader: i === 0,
            children: row.map((cell) => new docx.TableCell({ children: [new docx.Paragraph({ children: [new docx.TextRun({ text: cell, bold: i === 0 })] })] })),
          }),
      ),
    })
  const heading = (text: string, level: (typeof docx.HeadingLevel)[keyof typeof docx.HeadingLevel]) => new docx.Paragraph({ text, heading: level })
  const children = [
    heading(report.title, docx.HeadingLevel.TITLE),
    new docx.Paragraph({ children: [new docx.TextRun({ text: report.verdict, bold: true, size: 28 })] }),
    table({ head: ['Measure', 'Value'], rows: report.facts }),
    ...report.sections.flatMap((s) => [
      heading(s.heading, docx.HeadingLevel.HEADING_2),
      ...(s.paragraphs ?? []).map((p) => new docx.Paragraph(p)),
      ...(s.table ? [table(s.table)] : []),
    ]),
  ]
  return docx.Packer.toBlob(new docx.Document({ creator: 'Verity', title: report.title, sections: [{ children }] }))
}

/** Opens the print dialog, where "Save as PDF" produces the file. */
export function printReport(report: Report) {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.srcdoc = reportHtml(report)
  frame.onload = () => {
    frame.contentWindow!.focus()
    frame.contentWindow!.print()
    setTimeout(() => frame.remove(), 60_000)
  }
  document.body.append(frame)
}
