import { Sparkles } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { analysisOfRevision, editorialReport, revisedDocument } from '../lib/editorialReport'
import { argumentChecks, contributionLedger } from '../lib/ledger'
import type { Paper } from '../lib/paper'
import { reportPdf } from '../lib/paperReport'
import { download, reportDocx, reportHtml, type Report } from '../lib/report'
import { GOALS, revisedBlock, revisedSources, suggest, type Goal, type Proposal } from '../lib/revise'
import { Badge, Button, Card, Notice } from './ui'

const toggle = <T,>(set: Set<T>, value: T) => {
  const next = new Set(set)
  if (!next.delete(value)) next.add(value)
  return next
}

/** Contribution ledger, argument checks and a reviewable revision of the whole paper. The original is never changed. */
export function Revision({ paper }: { paper: Paper }) {
  const claims = useMemo(() => contributionLedger(paper), [paper])
  const checks = useMemo(() => argumentChecks(paper, claims), [paper, claims])
  const sections = paper.sections.map((s, i) => ({ title: s.title, i })).filter((s) => !/\b(references|bibliography|works cited)\b/i.test(s.title))
  const [skip, setSkip] = useState(new Set<number>())
  const [goal, setGoal] = useState<Goal>('clarity')
  const [proposals, setProposals] = useState<Proposal[]>()
  const [rejected, setRejected] = useState(new Set<string>())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const job = useRef<AbortController>(undefined)

  const accepted = proposals?.filter((p) => !p.blocked && !rejected.has(p.edit.id)) ?? []
  const sectionOf = (blockId: string) => paper.blocks.find((b) => b.id === blockId)!.section

  async function improve() {
    job.current = new AbortController()
    setError('')
    setProposals(undefined)
    setRejected(new Set())
    setBusy('Starting')
    try {
      setProposals(await suggest(paper.blocks.filter((b) => !skip.has(b.section) && sections.some((s) => s.i === b.section)), goal, job.current.signal, setBusy))
    } catch (e) {
      setError(job.current.signal.aborted ? 'Revision cancelled.' : (e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const rejectSection = (section: number, reject: boolean) =>
    setRejected((old) => {
      const next = new Set(old)
      for (const p of proposals ?? []) if (sectionOf(p.blockId) === section) next[reject ? 'add' : 'delete'](p.edit.id)
      return next
    })

  const report = () => editorialReport(paper, claims, checks, analysisOfRevision(paper, claims, proposals ?? [], accepted), goal)
  const save = async (build: () => Report, kind: 'pdf' | 'docx' | 'html', name: string) => {
    try {
      const made = kind === 'pdf' ? await reportPdf(build()) : kind === 'docx' ? await reportDocx(build()) : new Blob([reportHtml(build())], { type: 'text/html' })
      download(made, `${name}.${kind}`)
    } catch {
      setError(`The ${kind.toUpperCase()} file could not be created. Try another format.`)
    }
  }

  async function downloadLatex() {
    const files = revisedSources(paper, accepted)
    if (files.length === 1) return download(new Blob([files[0].source], { type: 'application/x-tex' }), `revised-${files[0].name.split('/').pop()}`)
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    for (const f of files) zip.file(f.name, f.source)
    download(await zip.generateAsync({ type: 'blob' }), 'revised-latex-sources.zip')
  }

  return (
    <div className="space-y-4" data-testid="revision">
      <Card>
        <h2 className="font-semibold">What the paper says it contributes</h2>
        <p className="text-sm text-muted">Sentences picked out by the phrases authors use to announce them. Check the list: it can miss claims worded differently.</p>
        {!claims.length && <p className="mt-2 text-sm">No announced claims were recognised.</p>}
        <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
          {claims.map((c) => (
            <li key={c.id} className="rounded-lg bg-sunken p-2 text-sm">
              <Badge>{c.kind}</Badge> <span className="text-xs text-muted">{c.id}, {c.section}, {c.where}, {c.attribution}</span>
              <p className="mt-1 font-serif">{c.text}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">Argument and consistency checks</h2>
        {!checks.length && <p className="text-sm text-muted">These checks found nothing to question.</p>}
        <ul className="mt-2 max-h-72 space-y-2 overflow-y-auto">
          {checks.map((c, i) => (
            <li key={i} className="text-sm"><Badge tone="warn">{c.problem}</Badge><p className="mt-1">{c.detail}</p><p className="text-muted">{c.action}</p></li>
          ))}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold">Revise the writing</h2>
        <p className="text-sm text-muted">A change that would alter a number, citation, negation, degree of certainty, cause, scope, comparison or name is blocked. You decide on the rest.</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {sections.map((s) => (
            <label key={s.i} className="flex items-center gap-1.5">
              <input type="checkbox" checked={!skip.has(s.i)} onChange={() => setSkip((old) => toggle(old, s.i))} />
              {s.title}
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-sm">Goal{' '}
            <select value={goal} onChange={(e) => setGoal(e.target.value as Goal)} className="rounded-md border border-line bg-surface px-2 py-1.5">
              {GOALS.map((g) => <option key={g}>{g}</option>)}
            </select>
          </label>
          <Button variant="primary" busy={!!busy} onClick={improve}><Sparkles className="size-4" aria-hidden />Suggest revisions</Button>
          {busy && <><span role="status" className="text-sm text-muted">{busy}…</span><Button onClick={() => job.current?.abort()}>Cancel</Button></>}
        </div>
        {error && <div className="mt-2"><Notice tone="bad">{error}</Notice></div>}
      </Card>

      {proposals && (
        <Card>
          <h2 className="font-semibold">
            Changes <Badge tone="good">{accepted.length} accepted</Badge> <Badge tone="warn">{proposals.filter((p) => p.blocked).length} blocked</Badge>
          </h2>
          {!proposals.length && <p className="mt-2 text-sm">No changes were suggested for the selected sections.</p>}
          <div className="max-h-[36rem] overflow-y-auto">
            {sections.filter((s) => proposals.some((p) => sectionOf(p.blockId) === s.i)).map((s) => (
              <div key={s.i} className="mt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto font-serif text-lg">{s.title}</h3>
                  <Button variant="ghost" onClick={() => rejectSection(s.i, false)}>Accept section</Button>
                  <Button variant="ghost" onClick={() => rejectSection(s.i, true)}>Reject section</Button>
                </div>
                <ul className="space-y-2">
                  {proposals.filter((p) => sectionOf(p.blockId) === s.i).map((p) => (
                    <li key={p.edit.id} className="rounded-lg bg-sunken p-2 text-sm">
                      <label className="flex items-center gap-2 text-xs text-muted">
                        <input type="checkbox" disabled={!!p.blocked} checked={!p.blocked && !rejected.has(p.edit.id)} onChange={() => setRejected((old) => toggle(old, p.edit.id))} />
                        {p.blocked ? `Blocked: ${p.blocked}` : p.edit.message}
                      </label>
                      <div className="mt-1 grid gap-2 font-serif md:grid-cols-2">
                        <p className="rounded bg-bad-soft p-1.5">{p.before}</p>
                        <p className="rounded bg-good-soft p-1.5">{p.after}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <h3 className="mt-4 font-semibold">Revised paper</h3>
          <div className="mt-1 max-h-72 overflow-y-auto rounded-lg border border-line p-3 font-serif leading-7" data-testid="revised-paper">
            {paper.blocks.map((b) => <p key={b.id} className="mt-2">{revisedBlock(b.text, b.id, accepted)}</p>)}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">Revised paper:</span>
            <Button onClick={() => save(() => revisedDocument(paper, accepted), 'docx', 'revised-paper')}>Word</Button>
            <Button onClick={() => save(() => revisedDocument(paper, accepted), 'pdf', 'revised-paper')}>PDF</Button>
            {paper.latex && <Button onClick={downloadLatex}>LaTeX</Button>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">Editorial report:</span>
            <Button variant="primary" onClick={() => save(report, 'docx', 'verity-editorial-report')}>Word</Button>
            <Button onClick={() => save(report, 'pdf', 'verity-editorial-report')}>PDF</Button>
            <Button onClick={() => save(report, 'html', 'verity-editorial-report')}>Web page</Button>
            <Button onClick={() => download(new Blob([JSON.stringify({ claims, checks, proposals, rejected: [...rejected] }, null, 2)], { type: 'application/json' }), 'verity-editorial-report.json')}>JSON</Button>
          </div>
        </Card>
      )}
    </div>
  )
}
