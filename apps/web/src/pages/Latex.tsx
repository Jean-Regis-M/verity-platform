import { FileUp, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CopyButton } from '../components/CopyButton'
import { Badge, Button, Card, Notice, PageTitle, Stat } from '../components/ui'
import { api, fixOffsets, type RewriteResult } from '../lib/api'
import { paragraphs, parseLatex, rewriteLatex, toSourceEdit, type Paragraph } from '../lib/latex'
import { MAX_UPLOAD, readZip } from '../lib/paper'
import { describeViolations, protectedChanges, sentenceAround } from '../lib/preservation'
import { download } from '../lib/report'
import type { Edit } from '../lib/text'

const SAMPLE = String.raw`\documentclass{article}
\begin{document}
\section{Introduction}
It is important to note that the the model is able to estimate $\hat{y} = \beta x$ in order to reduce error~\cite{smith2020}.

\begin{equation}\label{eq:loss}
L = \frac{1}{n}\sum_{i=1}^{n} (y_i - \hat{y}_i)^2
\end{equation}

Due to the fact that Equation~\ref{eq:loss} is convex, a large number of methods can be used.
\end{document}`

const GOALS = ['clarity', 'fluency', 'academic', 'concise', 'simplify', 'readability', 'paraphrase', 'technical'] as const

interface Change {
  edit: Edit
  line: number
  before: string
  after: string
}

/** The changed lines around one edit, for side-by-side review. */
function changeFor(source: string, edit: Edit): Change {
  const from = source.lastIndexOf('\n', edit.start - 1) + 1
  const end = source.indexOf('\n', edit.end)
  const to = end < 0 ? source.length : end
  const around = (middle: string) => (source.slice(Math.max(from, edit.start - 60), edit.start) + middle + source.slice(edit.end, Math.min(to, edit.end + 60))).trim()
  return { edit, line: source.slice(0, edit.start).split('\n').length, before: around(source.slice(edit.start, edit.end)), after: around(edit.replacement) }
}

export default function LatexPage() {
  const [source, setSource] = useState('')
  const [original, setOriginal] = useState('')
  const [filename, setFilename] = useState('document.tex')
  const [project, setProject] = useState<{ all: Map<string, string>; names: string[] }>()
  const [skip, setSkip] = useState(new Set<number>())
  const [goal, setGoal] = useState<(typeof GOALS)[number]>('clarity')
  const [edits, setEdits] = useState<Edit[]>()
  const [rejected, setRejected] = useState(new Set<string>())
  const [busy, setBusy] = useState('')
  const [blocked, setBlocked] = useState(0)
  const [error, setError] = useState('')

  const doc = useMemo(() => parseLatex(source), [source])
  const prose = useMemo(() => paragraphs(doc), [doc])
  const result = useMemo(() => edits && rewriteLatex(doc, edits.filter((e) => !rejected.has(e.id))), [doc, edits, rejected])
  const headingName = (i: number) => (i < 0 ? 'Opening' : doc.headings[i].title.replace(/\\[a-zA-Z]+|[{}$]/g, ''))
  const sections = [...new Set(prose.map((p) => p.heading))]

  const load = (next: string, name: string) => {
    setSource(next)
    setOriginal(next)
    setFilename(name)
    setEdits(undefined)
    setRejected(new Set())
    setSkip(new Set())
    setError('')
  }

  async function open(file?: File) {
    if (!file) return
    if (file.size > MAX_UPLOAD) return setError('Uploads are limited to 20 MB.')
    try {
      if (file.name.toLowerCase().endsWith('.zip')) {
        const zip = await readZip(await file.arrayBuffer())
        setProject({ all: zip.all, names: zip.files.map((f) => f.name) })
        load(zip.files[0].source, zip.files[0].name)
      } else {
        setProject(undefined)
        load(await file.text(), file.name)
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }

  /** Switching files keeps the accepted changes of the file you leave. */
  function choose(name: string) {
    if (!project) return
    project.all.set(filename, result?.source ?? source)
    load(project.all.get(name)!, name)
  }

  async function improve() {
    setBusy('Starting')
    setError('')
    setRejected(new Set())
    const chosen = prose.filter((p) => !skip.has(p.heading))
    const found: Edit[] = []
    let held = 0
    try {
      // paragraphs are grouped so that a long paper stays within the server's request limit
      const groups: Paragraph[][] = []
      for (const p of chosen) {
        const last = groups[groups.length - 1]
        if (last && last.reduce((n, q) => n + q.text.length + 2, p.text.length) < 30_000) last.push(p)
        else groups.push([p])
      }
      for (const [n, group] of groups.entries()) {
        setBusy(`Improving part ${n + 1} of ${groups.length}`)
        const text = group.map((p) => p.text).join('\n\n')
        const reply = await api<RewriteResult>('/v1/rewrite', { text, goal })
        for (const edit of fixOffsets(text, reply.edits)) {
          let from = 0
          for (const paragraph of group) {
            if (edit.start >= from && edit.end <= from + paragraph.text.length) {
              const mapped = toSourceEdit(paragraph, { ...edit, start: edit.start - from, end: edit.end - from })
              const local = paragraph.text
              const blocked = describeViolations(protectedChanges(...sentenceAround(local, edit.start - from, edit.end - from, edit.replacement)))
              if (mapped && !blocked) found.push({ ...mapped, id: `${n}-${edit.id}` })
              else if (blocked) held++
              break
            }
            from += paragraph.text.length + 2
          }
        }
      }
      setEdits(found)
      setBlocked(held)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  async function downloadProject() {
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    for (const [name, content] of project!.all) zip.file(name, name === filename ? (result?.source ?? source) : content)
    download(await zip.generateAsync({ type: 'blob' }), 'revised-latex-project.zip')
  }

  return (
    <>
      <PageTitle title="LaTeX workspace">
        Improve the prose in LaTeX without touching your maths, citations, references or commands. The source is checked for structure; it is not compiled.
      </PageTitle>

      <Card className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3.5 py-2 text-sm font-medium hover:bg-sunken focus-within:outline-2 focus-within:outline-accent">
            <FileUp className="size-4" aria-hidden />
            Open .tex or .zip
            <input data-testid="latex-upload" type="file" accept=".tex,.sty,.cls,.zip" className="sr-only" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <Button variant="ghost" onClick={() => { setProject(undefined); load(SAMPLE, 'sample.tex') }}>Use a sample</Button>
          {project && (
            <select aria-label="Project file" value={filename} onChange={(e) => choose(e.target.value)} className="rounded-md border border-line bg-surface px-2 py-1.5 text-sm">
              {project.names.map((n) => <option key={n}>{n}</option>)}
            </select>
          )}
        </div>
        <textarea
          aria-label="LaTeX source"
          value={source}
          onChange={(e) => { setSource(e.target.value); setOriginal(e.target.value); setEdits(undefined) }}
          rows={14}
          spellCheck={false}
          placeholder="Paste LaTeX source here"
          className="w-full resize-y rounded-lg border border-line bg-surface p-3 font-mono text-sm leading-6"
        />
      </Card>

      {error && <Notice tone="bad">{error}</Notice>}

      {source.trim() && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="latex-protected">
            <Stat label="Prose paragraphs" value={prose.length} />
            <Stat label="Equations protected" value={doc.equations} />
            <Stat label="Citation keys protected" value={doc.citeKeys.length} />
            <Stat label="Cross-references protected" value={doc.refs.length} />
          </div>
          {doc.problems.length > 0 ? (
            <Notice tone="warn"><ul>{doc.problems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>
          ) : (
            <Notice tone="good">Braces, environments and maths delimiters are balanced.</Notice>
          )}

          <Card>
            <h2 className="font-semibold">What to improve</h2>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {sections.map((s) => (
                <label key={s} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={!skip.has(s)} onChange={() => { setEdits(undefined); setSkip((old) => { const next = new Set(old); if (!next.delete(s)) next.add(s); return next }) }} />
                  {headingName(s)}
                </label>
              ))}
              {!sections.length && <span className="text-muted">No prose was found.</span>}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <label className="text-sm">Goal{' '}
                <select value={goal} onChange={(e) => setGoal(e.target.value as typeof goal)} className="rounded-md border border-line bg-surface px-2 py-1.5">
                  {GOALS.map((g) => <option key={g}>{g}</option>)}
                </select>
              </label>
              <Button variant="primary" busy={!!busy} disabled={!prose.some((p) => !skip.has(p.heading))} onClick={improve}><Sparkles className="size-4" aria-hidden />Humanize the prose</Button>
              {busy && <span role="status" className="text-sm text-muted">{busy}…</span>}
            </div>
          </Card>

          {result && edits && (
            <Card>
              {!result.safe && <Notice tone="bad">The changes would have altered protected syntax, so none were applied.</Notice>}
              <h2 className="font-semibold">Changes <Badge tone="good">{result.applied.length} applied</Badge></h2>
              <p className="text-sm text-muted">Untick a change to keep your wording. Protected syntax is identical to the original.{blocked > 0 && ` ${blocked} suggestion(s) were blocked because they would change a number, certainty, scope or other claim.`}</p>
              {!edits.length && <p className="mt-2 text-sm">No changes were suggested for the selected sections.</p>}
              <ul className="mt-2 space-y-2">
                {edits.map((edit) => {
                  const c = changeFor(source, edit)
                  return (
                    <li key={edit.id} className="rounded-lg bg-sunken p-2 text-sm">
                      <label className="flex items-center gap-2 text-xs text-muted">
                        <input type="checkbox" checked={!rejected.has(edit.id)} onChange={() => setRejected((old) => { const next = new Set(old); if (!next.delete(edit.id)) next.add(edit.id); return next })} />
                        Line {c.line}: {edit.message}
                      </label>
                      <div className="mt-1 grid gap-2 font-mono text-xs md:grid-cols-2">
                        <p className="break-words rounded bg-bad-soft p-1.5">{c.before}</p>
                        <p className="break-words rounded bg-good-soft p-1.5">{c.after}</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <label className="mt-3 block text-sm font-semibold">
                Revised source
                <textarea readOnly rows={10} value={result.source} className="mt-1 w-full rounded-lg border border-line bg-surface p-3 font-mono text-sm font-normal" />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <CopyButton text={result.source} label="Copy LaTeX" />
                <Button variant="primary" onClick={() => download(new Blob([result.source], { type: 'application/x-tex' }), `revised-${filename.split('/').pop()}`)}>Download .tex</Button>
                {project && <Button onClick={downloadProject}>Download project .zip</Button>}
                <Button onClick={() => download(new Blob([original], { type: 'application/x-tex' }), `original-${filename.split('/').pop()}`)}>Download original</Button>
              </div>
            </Card>
          )}
        </div>
      )}
    </>
  )
}
