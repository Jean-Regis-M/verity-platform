/** The revised paper and the report of what changed. */
import type { ArgumentCheck, Claim } from './ledger'
import type { Paper } from './paper'
import { protectedChanges } from './preservation'
import type { Report } from './report'
import { revisedBlock, type Proposal } from './revise'

export function revisedDocument(paper: Paper, accepted: Proposal[]): Report {
  return {
    title: paper.name.replace(/\.[a-z]+$/i, ''),
    verdict: 'Revised text',
    facts: [['Accepted changes', String(accepted.length)]],
    sections: paper.sections.map((s, i) => ({ heading: s.title, paragraphs: paper.blocks.filter((b) => b.section === i).map((b) => revisedBlock(b.text, b.id, accepted)) })),
  }
}

/** Checks the revised document again, independently of the per-change lock. */
export function analysisOfRevision(paper: Paper, claims: Claim[], proposals: Proposal[], accepted: Proposal[]) {
  const revised = paper.blocks.map((b) => revisedBlock(b.text, b.id, accepted))
  const altered = paper.blocks.flatMap((b, i) => protectedChanges(b.text, revised[i]).map((v) => ({ where: b.where, ...v })))
  const whole = revised.join('\n')
  const claimsIntact = claims.filter((c) => c.numbers.every((n) => whole.includes(n)) && c.citations.every((x) => whole.includes(x))).length
  return { proposals, accepted, altered, claimsIntact }
}

export function editorialReport(paper: Paper, claims: Claim[], checks: ArgumentCheck[], r: ReturnType<typeof analysisOfRevision>, goal: string): Report {
  const blocked = r.proposals.filter((p) => p.blocked)
  const declined = r.proposals.filter((p) => !p.blocked && !r.accepted.includes(p))
  const changes = (items: Proposal[], reason = false) => ({
    table: { head: ['Before', 'After', reason ? 'Why blocked' : 'Reason'], rows: items.map((p) => [p.before, p.after, reason ? p.blocked : p.edit.message]) },
  })
  return {
    title: 'VERITY editorial report',
    verdict: `${r.accepted.length} changes accepted, ${blocked.length} blocked to protect meaning, ${declined.length} declined`,
    facts: [
      ['Document', `${paper.name} (${paper.format})`],
      ['Words', String(paper.words)],
      ['Editing goal', goal],
      ['Date', new Date().toISOString().slice(0, 10)],
      ['Claims recognised / numbers and citations intact', `${claims.length} / ${r.claimsIntact}`],
      ['Protected items altered in the revised paper', String(r.altered.length)],
    ],
    sections: [
      { heading: 'Contribution ledger', ...(claims.length ? { table: { head: ['ID', 'Kind', 'Statement', 'Location', 'Attribution'], rows: claims.map((c) => [c.id, c.kind, c.text, `${c.section}, ${c.where}`, c.attribution]) } } : { paragraphs: ['No announced claims were recognised.'] }) },
      { heading: 'Argument and consistency checks', ...(checks.length ? { table: { head: ['Problem', 'Detail', 'Suggested action'], rows: checks.map((c) => [c.problem, c.detail, c.action]) } } : { paragraphs: ['Nothing was flagged.'] }) },
      { heading: 'Accepted changes', ...(r.accepted.length ? changes(r.accepted) : { paragraphs: ['None.'] }) },
      { heading: 'Blocked changes', ...(blocked.length ? changes(blocked, true) : { paragraphs: ['None.'] }) },
      { heading: 'Declined changes', ...(declined.length ? changes(declined) : { paragraphs: ['None.'] }) },
      {
        heading: 'Preservation check of the revised paper',
        paragraphs: r.altered.length
          ? r.altered.map((v) => `${v.where}: ${v.kind}, removed [${v.lost.join(', ')}], added [${v.added.join(', ')}]`)
          : ['Numbers, citations, negations, certainty words, causal words, scope words, comparisons and names are the same in the original and the revised text.'],
      },
      {
        heading: 'Method and limits',
        paragraphs: [
          'Suggestions come from rule-based edits on the server. The preservation check compares words and symbols; it does not understand meaning, so read every accepted change.',
          'Revision does not remove plagiarism. Borrowed wording needs quotation or a citation, whatever its phrasing. Run the similarity check on the revised text.',
          'No claim is made about how an AI detector will score this text.',
        ],
      },
    ],
  }
}
