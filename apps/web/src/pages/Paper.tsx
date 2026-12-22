import { FileDown, FileSearch, FileUp, Printer } from 'lucide-react'
import { useRef, useState, type DragEvent } from 'react'
import { Metrics } from '../components/Metrics'
import { Revision } from '../components/Revision'
import { Versions } from '../components/Versions'
import { Badge, Button, Card, Empty, Notice, PageTitle, Stat, type Tone } from '../components/ui'
import { analysePaper, type Analysis, type PaperFinding } from '../lib/analyze'
import { verifyDois, type DoiCheck } from '../lib/citations'
import { readPaper, readPasted, type Paper } from '../lib/paper'
import { analysisJson, findingsCsv, paperReport, reportPdf } from '../lib/paperReport'
import { download, printReport, reportDocx, reportHtml } from '../lib/report'
import { DETECTOR_STATUS } from '../lib/detectorStatus'

const TONE: Record<PaperFinding['severity'], Tone> = { high: 'bad', medium: 'warn', low: 'info' }
const CATEGORIES = ['all', 'similarity', 'writing', 'grammar', 'citation'] as const

export default function PaperPage() {
  const [paper, setPaper] = useState<Paper>()
  const [analysis, setAnalysis] = useState<Analysis>()
  const [pasted, setPasted] = useState('')
  const [options, setOptions] = useState({ similarity: true, live: false, grammar: true })
  const [ran, setRan] = useState(options)
  const [progress, setProgress] = useState<{ step: string; done: number; total: number }>()
  const [error, setError] = useState('')
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('all')
  const [reviewed, setReviewed] = useState(new Set<string>())
  const [dois, setDois] = useState<DoiCheck[]>([])
  const [checkingDois, setCheckingDois] = useState(false)
  const [focus, setFocus] = useState('')
  const [reading, setReading] = useState(false)
  const job = useRef<AbortController>(undefined)

  const reset = (next?: Paper) => {
    job.current?.abort()
    setPaper(next)
    setAnalysis(undefined)
    setDois([])
    setReviewed(new Set())
    setError('')
    setFocus('')
  }

  async function open(files: File[]) {
    if (!files.length) return
    reset()
    setReading(true)
    try {
      reset(await readPaper(files))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setReading(false)
    }
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    void open([...event.dataTransfer.files])
  }

  async function run() {
    if (!paper) return
    const controller = new AbortController()
    job.current = controller
    setError('')
    setAnalysis(undefined)
    setReviewed(new Set())
    try {
      setRan(options)
      setAnalysis(await analysePaper(paper, options, controller.signal, (step, done, total) => setProgress({ step, done, total })))
    } catch (e) {
      setError(controller.signal.aborted ? 'Analysis cancelled.' : (e as Error).message)
    } finally {
      setProgress(undefined)
    }
  }

  async function checkDois() {
    if (!analysis) return
    setCheckingDois(true)
    try {
      setDois(await verifyDois(analysis.citations.references))
    } finally {
      setCheckingDois(false)
    }
  }

  const name = `verity-paper-report-${analysis?.started.slice(0, 10)}`
  const build = () => paperReport(paper!, analysis!, dois, reviewed)
  const save = async (make: () => Promise<Blob> | Blob, extension: string) => {
    try {
      download(await make(), `${name}.${extension}`)
    } catch {
      setError(`The ${extension.toUpperCase()} file could not be created. Try another format.`)
    }
  }
  const show = (blockId: string) => {
    setFocus(blockId)
    document.getElementById(`block-${blockId}`)?.scrollIntoView({ block: 'center' })
  }
  const findings = analysis?.findings.filter((f) => category === 'all' || f.category === category) ?? []
  const withDoi = analysis?.citations.references.filter((r) => r.doi).length ?? 0

  return (
    <>
      <PageTitle title="Research paper analyzer">
        Check a whole paper or thesis chapter section by section, then download the report. Your file is read in your browser; only its text is sent for analysis, and it is not stored.
      </PageTitle>

      <Card className="mb-4">
        <div onDragOver={(e) => e.preventDefault()} onDrop={drop} className="rounded-lg border-2 border-dashed border-line p-5 text-center">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3.5 py-2 text-sm font-medium hover:bg-sunken focus-within:outline-2 focus-within:outline-accent">
            <FileUp className="size-4" aria-hidden />
            Choose a paper
            <input data-testid="paper-upload" type="file" multiple accept=".pdf,.docx,.txt,.md,.tex,.bib,.zip" className="sr-only" onChange={(e) => { void open([...(e.target.files ?? [])]); e.target.value = '' }} />
          </label>
          <p className="mt-2 text-sm text-muted">Or drop it here: PDF, Word, text, Markdown, LaTeX (.tex with .bib) or a .zip of a LaTeX project, up to 20 MB.</p>
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium">Paste the document instead</summary>
          <textarea aria-label="Paste the document" rows={8} value={pasted} onChange={(e) => setPasted(e.target.value)} className="mt-2 w-full rounded-lg border border-line bg-surface p-3 font-mono text-sm" />
          <Button className="mt-2" disabled={!pasted.trim()} onClick={() => reset(readPasted(pasted))}>Read pasted text</Button>
        </details>
      </Card>

      {reading && <Notice>Reading the document…</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      {!paper && !reading && !error && <Empty title="No document yet">Add a paper to see its sections before anything is analysed.</Empty>}

      {paper && (
        <Card className="mb-4">
          <h2 className="font-serif text-xl">{paper.name}</h2>
          <p className="text-sm text-muted">{paper.format}: {paper.words.toLocaleString()} words in {paper.sections.length} sections and {paper.blocks.length} paragraphs.</p>
          {paper.notes.map((n) => <p key={n} className="mt-1 text-sm text-warn">{n}</p>)}
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={options.grammar} onChange={(e) => setOptions({ ...options, grammar: e.target.checked })} />Grammar and spelling</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={options.similarity} onChange={(e) => setOptions({ ...options, similarity: e.target.checked })} />Similarity check</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={options.live} disabled={!options.similarity} onChange={(e) => setOptions({ ...options, live: e.target.checked })} />Search public sources (sends short queries to Wikipedia, OpenAlex, Crossref, arXiv)</label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button variant="primary" busy={!!progress} onClick={run}><FileSearch className="size-4" aria-hidden />Analyse the whole document</Button>
            {progress && <Button onClick={() => job.current?.abort()}>Cancel</Button>}
          </div>
          {progress && (
            <div className="mt-3" role="status">
              <progress className="h-2 w-full" value={progress.done} max={progress.total} />
              <p className="text-sm text-muted">{progress.step}…</p>
            </div>
          )}
        </Card>
      )}

      {paper && <div className="mb-4"><Revision key={paper.name + paper.words} paper={paper} /></div>}

      <div className="mb-4 empty:hidden">
        <Versions paper={paper} analysis={analysis} options={ran} />
      </div>

      {analysis && paper && (
        <div className="space-y-4" data-testid="paper-results">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Findings" value={analysis.findings.length} />
            <Stat label="Sections assessed" value={`${analysis.sections.filter((s) => s.status === 'analysed').length} / ${analysis.sections.length}`} />
            <Stat label="Words in matching passages" value={analysis.similarity.checked ? analysis.similarity.matchedWords : 'not run'} />
            <Stat label="Citation problems" value={analysis.citations.issues.filter((i) => i.kind !== 'missing DOI').length} />
          </div>
          {analysis.unprocessed.length > 0 && (
            <Notice tone="warn">
              Some steps did not finish. The rest of the results are complete. Run the analysis again to retry.
              <ul className="mt-1 list-disc pl-5">{analysis.unprocessed.map((u) => <li key={u}>{u}</li>)}</ul>
            </Notice>
          )}

          <Metrics key={analysis.reportId} paper={paper} analysis={analysis} grammar={ran.grammar} reviewed={reviewed} />

          <Card className="flex flex-wrap items-center gap-2">
            <div className="mr-auto">
              <h2 className="font-semibold">Download the report</h2>
              <p className="text-sm text-muted">Report {analysis.reportId.slice(0, 8)}, made on your device.</p>
            </div>
            <Button variant="primary" onClick={() => save(() => reportPdf(build()), 'pdf')}><FileDown className="size-4" aria-hidden />PDF</Button>
            <Button onClick={() => save(() => reportDocx(build()), 'docx')}>Word</Button>
            <Button onClick={() => save(() => new Blob([reportHtml(build())], { type: 'text/html' }), 'html')}>Web page</Button>
            <Button onClick={() => save(() => new Blob([analysisJson(paper, analysis, dois, reviewed)], { type: 'application/json' }), 'json')}>JSON</Button>
            <Button onClick={() => save(() => new Blob([findingsCsv(analysis, reviewed)], { type: 'text/csv;charset=utf-8' }), 'csv')}>CSV</Button>
            <Button variant="ghost" aria-label="Print the report" onClick={() => printReport(build())}><Printer className="size-4" aria-hidden /></Button>
          </Card>

          <Card>
            <h2 className="font-semibold">AI-associated writing signals by section</h2>
            <p className="text-sm text-muted">{DETECTOR_STATUS}. Output of a writing-style model; it does not show who wrote a section. <a className="underline" href="#/validation">Test results</a></p>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="text-muted"><th className="py-1 pr-3 font-medium">Section</th><th className="pr-3 font-medium">Words</th><th className="pr-3 font-medium">Result</th><th className="font-medium">Why</th></tr></thead>
                <tbody>
                  {analysis.sections.map((s, i) => (
                    <tr key={i} className="border-t border-line align-top">
                      <td className="py-1.5 pr-3 font-medium">{s.title}</td>
                      <td className="pr-3 tabular-nums">{s.words}</td>
                      <td className="pr-3">{s.signal}{s.uncertainty && <span className="block text-xs text-muted">{s.uncertainty} uncertainty</span>}</td>
                      <td className="text-xs text-muted">{s.indicators.join(' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <h2 className="font-semibold">Citations</h2>
            <p className="text-sm text-muted">{analysis.citations.style}: {analysis.citations.citations} citations, {analysis.citations.references.length} references read, {withDoi} with a DOI.</p>
            {withDoi > 0 && <Button className="mt-2" busy={checkingDois} onClick={checkDois}>Verify DOIs with Crossref</Button>}
            {dois.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm">
                {dois.map((d) => <li key={d.doi}><Badge tone={d.status === 'found' ? 'good' : d.status === 'could not check' ? 'info' : 'warn'}>{d.status}</Badge> <span className="break-all">{d.doi}</span></li>)}
              </ul>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="max-h-[42rem] overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">Findings</h2>
                <select aria-label="Finding category" value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className="rounded-md border border-line bg-surface px-2 py-1 text-sm">
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c === 'all' ? 'All findings' : c}</option>)}
                </select>
              </div>
              {!findings.length && <p className="mt-2 text-sm text-muted">Nothing found in this category.</p>}
              <ul className="mt-2 space-y-2">
                {findings.slice(0, 200).map((f) => (
                  <li key={f.id} className="rounded-lg bg-sunken p-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={TONE[f.severity]}>{f.category}</Badge>
                      <span className="text-xs text-muted">{f.id}, {f.section}{f.where && `, ${f.where}`}</span>
                      <label className="ml-auto flex items-center gap-1 text-xs"><input type="checkbox" checked={reviewed.has(f.id)} onChange={() => setReviewed((r) => { const next = new Set(r); if (!next.delete(f.id)) next.add(f.id); return next })} />Reviewed</label>
                    </div>
                    {f.excerpt && <p className="mt-1 font-serif">“{f.excerpt}”</p>}
                    <p className="mt-1">{f.explanation}</p>
                    {f.category === 'similarity' && <p className="break-all text-xs text-muted">{f.evidence}</p>}
                    <p className="text-muted">{f.action}</p>
                    {f.blockId && <button type="button" className="text-accent underline" onClick={() => show(f.blockId)}>Show in document</button>}
                  </li>
                ))}
              </ul>
              {findings.length > 200 && <p className="mt-2 text-sm text-muted">Showing the first 200 of {findings.length}. The downloads contain all of them.</p>}
            </Card>
            <Card className="max-h-[42rem] overflow-y-auto">
              <h2 className="font-semibold">Document</h2>
              {paper.blocks.map((b, i) => (
                <div key={b.id}>
                  {paper.blocks[i - 1]?.section !== b.section && <h3 className="mt-3 font-serif text-lg">{paper.sections[b.section].title}</h3>}
                  <p id={`block-${b.id}`} className={`mt-1 rounded p-1 font-serif leading-7 ${focus === b.id ? 'bg-accent-soft' : ''}`}>{b.text}</p>
                </div>
              ))}
            </Card>
          </div>
        </div>
      )}
    </>
  )
}
