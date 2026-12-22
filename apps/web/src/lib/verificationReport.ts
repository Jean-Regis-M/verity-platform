/** The before-and-after comparison as a downloadable report. */
import type { PaperFinding } from './analyze'
import type { Comparison } from './compare'
import type { Report } from './report'
import type { Version } from './versions'

const label = (v: Version) => `version ${v.number}, ${v.paper.name}, saved ${v.saved.slice(0, 16).replace('T', ' ')} UTC`

export function verificationReport(a: Version, b: Version, c: Comparison): Report {
  const list = (heading: string, findings: PaperFinding[]) => ({
    heading: `${heading} (${findings.length})`,
    paragraphs: findings.length ? undefined : ['None.'],
    table: findings.length ? { head: ['Category', 'Section', 'Passage', 'Explanation'], rows: findings.map((f) => [f.category, f.section, f.excerpt, f.explanation]) } : undefined,
  })
  return {
    title: 'VERITY revision verification',
    verdict: c.status,
    facts: [
      ['Earlier', label(a)],
      ['Later', label(b)],
      ['Earlier fingerprint (SHA-256)', a.fingerprint],
      ['Later fingerprint (SHA-256)', b.fingerprint],
      ['Analysis rules', `${a.engine} to ${b.engine}`],
      ['Detection models', `${a.analysis.modelVersions.join(', ') || 'none'} to ${b.analysis.modelVersions.join(', ') || 'none'}`],
      ['Shared word sequences', `${Math.round(c.overlap * 100)}% of the shorter version`],
      ['Paragraphs unchanged / revised / removed / added', Object.values(c.paragraphs).join(' / ')],
    ],
    sections: [
      { heading: 'Why this verdict', paragraphs: c.reasons },
      { heading: 'Measures', table: { head: ['Measure', 'Earlier', 'Later', 'Change', 'Result'], rows: c.measures.map((m) => [m.name, m.before, m.after, m.change, m.direction]) } },
      { heading: 'Check these', paragraphs: c.concerns.length ? c.concerns : ['No content was lost.'] },
      {
        heading: `Paragraphs whose claims changed (${c.meaning.length})`,
        paragraphs: c.meaning.length ? undefined : ['No change to numbers, citations, negation, certainty, cause, scope, comparison or names was found. This is a word-level check, not proof that the meaning is the same.'],
        table: c.meaning.length ? { head: ['Where', 'What changed', 'Earlier', 'Later'], rows: c.meaning.map((m) => [m.where, m.changes, m.before, m.after]) } : undefined,
      },
      {
        heading: `Wording to read (${c.wording.length})`,
        paragraphs: ['Words were replaced or moved without changing a protected claim. Only a reader can tell whether the meaning held.'],
        table: c.wording.length ? { head: ['Where', 'What changed', 'Earlier', 'Later'], rows: c.wording.map((m) => [m.where, m.changes, m.before, m.after]) } : undefined,
      },
      list('Resolved', c.findings.resolved),
      list('No longer present because the passage was removed', c.findings.removed),
      list('Still open', c.findings.remaining),
      list('New in this version', c.findings.introduced),
      { heading: 'Sections', table: { head: ['Section', 'Findings before', 'Findings after', 'AI-associated signal'], rows: c.sections.map((s) => [s.title, String(s.before), String(s.after), s.signal]) } },
      { heading: 'Limitations', paragraphs: [...c.notes, 'A verified improvement means the listed checks improved. It does not mean the paper is correct, original or ready to submit.'] },
    ],
  }
}
