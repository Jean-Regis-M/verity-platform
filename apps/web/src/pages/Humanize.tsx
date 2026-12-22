import { diffWordsWithSpace } from 'diff'
import { Check, Download, Redo2, RotateCcw, Undo2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CopyButton } from '../components/CopyButton'
import { DocumentInput } from '../components/DocumentInput'
import { Badge, Button, Card, Notice, PageTitle, Select, Stat } from '../components/ui'
import { api, fixOffsets, type RewriteResult, type Validation } from '../lib/api'
import { useAutoRun } from '../lib/autorun'
import { applyToHtml } from '../lib/doc'
import { MAX_CHARS } from '../lib/files'
import { ml } from '../lib/ml'
import { download } from '../lib/report'
import { useStore } from '../lib/store'
import { cosine } from '../lib/stats'
import { applyEdits, segment, splitSentences, type Edit } from '../lib/text'

const GOALS: [string, string][] = [
  ['clarity', 'Improve clarity'],
  ['fluency', 'Improve fluency'],
  ['readability', 'Improve readability'],
  ['paraphrase', 'Paraphrase'],
  ['academic', 'Academic formal'],
  ['technical', 'Technical'],
  ['professional', 'Professional'],
  ['concise', 'Concise'],
  ['simplify', 'Simplify language'],
  ['conversational', 'Natural conversational'],
  ['expand', 'Expand explanation'],
]
const LEVELS: [string, string][] = [['light', 'Light'], ['moderate', 'Moderate'], ['extensive', 'Extensive']]

const NEURAL_INSTRUCTION: Record<string, string> = {
  clarity: 'Rewrite this sentence so it is clearer.',
  fluency: 'Rewrite this sentence so it reads more fluently.',
  readability: 'Rewrite this sentence so it is easier to read.',
  paraphrase: 'Paraphrase this sentence with a different structure and the same meaning.',
  academic: 'Rewrite this sentence in formal academic English.',
  technical: 'Rewrite this sentence in precise technical English.',
  professional: 'Rewrite this sentence in professional business English.',
  concise: 'Rewrite this sentence more concisely.',
  simplify: 'Rewrite this sentence in plain English.',
  conversational: 'Rewrite this sentence in a natural conversational voice.',
  expand: 'Rewrite this sentence, explaining its point a little more fully without adding new facts.',
}

interface Proposal extends Edit {
  neural?: { similarity: number; validation: Validation }
}

export default function Humanize() {
  const store = useStore()
  const [params] = useSearchParams()
  const [goal, setGoal] = useState(params.get('goal') ?? 'clarity')
  const [level, setLevel] = useState('moderate')
  const [terms, setTerms] = useState('')
  const [state, setState] = useState<{ busy?: string; error?: string; slow?: boolean }>({})
  const [result, setResult] = useState<RewriteResult & { proposals: Proposal[] }>()
  const [past, setPast] = useState<Set<string>[]>([new Set()])
  const [cursor, setCursor] = useState(0)
  const [manual, setManual] = useState<string>()
  const [finalCheck, setFinalCheck] = useState<Validation>()
  const [notice, setNotice] = useState('')

  const accepted = past[cursor]
  const current = result && result.original === store.text ? result : undefined
  const terminology = useMemo(() => terms.split(',').map((t) => t.trim()).filter(Boolean), [terms])
  const revised = current ? (manual ?? applyEdits(current.original, current.proposals.filter((p) => accepted.has(p.id)))) : ''

  function choose(next: Set<string>) {
    setPast([...past.slice(0, cursor + 1), next])
    setCursor(cursor + 1)
    setManual(undefined)
    setFinalCheck(undefined)
  }
  const toggle = (id: string) => {
    const next = new Set(accepted)
    if (!next.delete(id)) next.add(id)
    choose(next)
  }

  async function run() {
    const text = store.text
    setState({ busy: 'rules' })
    setNotice('')
    try {
      const data = await api<RewriteResult>('/v1/rewrite', { text, goal, level, terminology }, { slow: () => setState({ busy: 'rules', slow: true }) })
      const proposals = fixOffsets(text, data.edits)
      setResult({ ...data, original: text, proposals, findings: fixOffsets(text, data.findings) })
      setPast([new Set()])
      setCursor(0)
      setManual(undefined)
      setFinalCheck(undefined)
      setState({})
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  /** Sentence-by-sentence model suggestions. A suggestion that fails a preservation check is never offered. */
  async function neural() {
    if (!current) return
    const text = current.original
    const sentences = splitSentences(text).filter((s) => s.text.split(/\s+/).length >= 6).slice(0, 12)
    const progress = (busy: string) => setState({ busy })
    try {
      progress('Preparing the in-browser model (about 390 MB on first use)')
      const outputs = await ml.paraphrase(sentences.map((s) => s.text), NEURAL_INSTRUCTION[goal], progress)
      const vectors = await ml.embed([...sentences.map((s) => s.text), ...outputs], progress)
      const offered: Proposal[] = []
      let rejected = 0
      for (const [i, s] of sentences.entries()) {
        if (!outputs[i] || outputs[i] === s.text) continue
        const similarity = cosine(vectors[i], vectors[sentences.length + i])
        const validation = await api<Validation>('/v1/writing/validate', { original: s.text, revised: outputs[i], terminology })
        if (validation.verdict === 'fail' || similarity < 0.8) {
          rejected++
          continue
        }
        offered.push({
          id: `n${i}`, start: s.start, end: s.end, original: s.text, replacement: outputs[i], category: 'neural rewrite',
          rule: 'neural', message: 'Suggested by a small language model. Read it carefully: it can change meaning.',
          confidence: 'low', neural: { similarity, validation },
        })
      }
      // a model suggestion replaces rule edits inside the same sentence
      const rules = current.proposals.filter((p) => !p.neural && !offered.some((n) => p.start < n.end && p.end > n.start))
      setResult({ ...current, proposals: [...rules, ...offered].sort((a, b) => a.start - b.start) })
      choose(new Set([...accepted].filter((id) => rules.some((r) => r.id === id))))
      setNotice(`${offered.length} model suggestions passed the checks; ${rejected} were discarded for changing facts or drifting in meaning.`)
      setState({})
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  async function verify() {
    if (!current) return
    try {
      setFinalCheck(await api<Validation>('/v1/writing/validate', { original: current.original, revised: revised || ' ', terminology }))
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  function applyToDocument() {
    if (!current) return
    const chosen = current.proposals.filter((p) => accepted.has(p.id))
    store.saveSnapshot() // the original stays recoverable in History
    store.replaceHtml(applyToHtml(store.html, chosen))
    setResult(undefined)
    setNotice(`${chosen.length} changes applied to your document. The previous version is in History.`)
  }

  useAutoRun(run)

  const marks = current?.proposals.map((p) => ({ id: p.id, start: p.start, end: p.end })) ?? []
  const validation = finalCheck ?? current?.validation

  return (
    <>
      <PageTitle title="Humanizer and paraphraser">
        Make writing clearer and more natural while keeping your meaning, facts and citations. Every change is yours to accept or reject. This
        tool does not disguise copying, and no rewrite can promise to pass any detector.
      </PageTitle>

      <DocumentInput label="Text to improve" />
      <Card className="mb-4">
        <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_auto]">
          <Select label="Objective" value={goal} onChange={setGoal} options={GOALS} />
          <Select label="Transformation level" value={level} onChange={setLevel} options={LEVELS} />
          <label className="flex flex-col gap-1 text-xs font-medium text-muted">
            Terms that must not change (comma separated)
            <input value={terms} onChange={(e) => setTerms(e.target.value)} maxLength={1000} className="rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-ink" placeholder="e.g. Winnowing, p-value" />
          </label>
          <Button variant="primary" busy={state.busy === 'rules'} disabled={!store.text.trim() || store.text.length > MAX_CHARS || !!state.busy} onClick={run}>
            Analyse and rewrite
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted">Language: English. Technical terms, numbers, quotations, citations, equations, code and links are protected.</p>
      </Card>

      {state.slow && <Notice>The free server is waking up. This can take up to a minute.</Notice>}
      {state.busy && state.busy !== 'rules' && <Notice>{state.busy}…</Notice>}
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      {notice && <div className="mb-3"><Notice tone="good">{notice}</Notice></div>}
      {result && !current && <Notice tone="warn">The document changed since this analysis. Run it again.</Notice>}

      {current && (
        <div className="space-y-4">
          {current.notes.map((n) => <Notice key={n}>{n}</Notice>)}
          {current.withheld > 0 && <Notice tone="warn">{current.withheld} possible edits were withheld because they would have changed a fact or citation.</Notice>}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={() => choose(new Set(current.proposals.map((p) => p.id)))}><Check className="size-4" aria-hidden />Accept all</Button>
            <Button onClick={() => choose(new Set())}><X className="size-4" aria-hidden />Reject all</Button>
            <Button onClick={() => { setCursor(cursor - 1); setManual(undefined); setFinalCheck(undefined) }} disabled={cursor === 0}><Undo2 className="size-4" aria-hidden />Undo</Button>
            <Button onClick={() => { setCursor(cursor + 1); setManual(undefined); setFinalCheck(undefined) }} disabled={cursor >= past.length - 1}><Redo2 className="size-4" aria-hidden />Redo</Button>
            <Button onClick={() => choose(new Set())} disabled={!accepted.size && manual === undefined}><RotateCcw className="size-4" aria-hidden />Restore original</Button>
            <span className="grow" />
            <Button onClick={neural} disabled={!!state.busy} title="Runs a small language model on your device">Add model suggestions</Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <h2 className="mb-2 text-sm font-semibold text-muted">Original</h2>
              <div className="whitespace-pre-wrap font-serif text-lg leading-8" data-testid="original">
                {segment(current.original, marks).map((part, i) =>
                  part.id ? (
                    <button key={i} type="button" onClick={() => toggle(part.id!)} className={`inline text-left ${accepted.has(part.id) ? 'hl-active hl' : 'hl hl-style'}`} title="Click to accept or reject">
                      {part.text}
                    </button>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
              </div>
            </Card>
            <Card>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-muted">Improved ({accepted.size} of {current.proposals.length} changes)</h2>
                <CopyButton text={revised} label="Copy improved text" variant="primary" />
              </div>
              <div className="whitespace-pre-wrap font-serif text-lg leading-8" data-testid="revised">
                {diffWordsWithSpace(current.original, revised).map((part, i) =>
                  part.added ? <ins key={i} className="diff">{part.value}</ins> : part.removed ? <del key={i} className="diff">{part.value}</del> : <span key={i}>{part.value}</span>,
                )}
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-sm text-muted">Edit the improved text by hand</summary>
                <textarea aria-label="Improved text" value={revised} onChange={(e) => { setManual(e.target.value); setFinalCheck(undefined) }} rows={8} className="mt-2 w-full rounded-lg border border-line bg-surface p-3 font-serif" />
                {manual !== undefined && (
                  <Button onClick={() => { store.saveSnapshot(); store.replaceHtml(manual.split(/\n{2,}/).map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('')); setResult(undefined); setNotice('Your edited text replaced the document. The previous version is in History.') }}>
                    Use my edited text (plain formatting)
                  </Button>
                )}
              </details>
            </Card>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={applyToDocument} disabled={!accepted.size || manual !== undefined}>Apply accepted changes to document</Button>
            <Button onClick={verify}>Check meaning preservation</Button>
            <CopyButton text={revised} label="Copy improved text" />
            <Button onClick={() => download(new Blob([revised], { type: 'text/plain;charset=utf-8' }), 'verity-improved-text.txt')}><Download className="size-4" aria-hidden />Download text</Button>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <h2 className="font-semibold">Changes</h2>
              {!current.proposals.length && <p className="mt-1 text-sm text-muted">The rules found nothing to change at this level.</p>}
              <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto" data-testid="changes">
                {current.proposals.map((p) => (
                  <li key={p.id} className="rounded-lg bg-sunken p-2.5 text-sm">
                    <Badge tone={p.neural ? 'warn' : 'info'}>{p.category}</Badge>
                    <p className="mt-1 font-serif"><del className="diff">{p.original}</del> <ins className="diff">{p.replacement.trim() ? p.replacement : '(removed)'}</ins></p>
                    <p className="text-muted">{p.message}{p.neural && ` Meaning similarity ${p.neural.similarity.toFixed(2)}.`}</p>
                    <Button className="mt-1.5" variant={accepted.has(p.id) ? 'primary' : 'secondary'} aria-pressed={accepted.has(p.id)} onClick={() => toggle(p.id)}>
                      {accepted.has(p.id) ? 'Accepted' : 'Accept'}
                    </Button>
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <h2 className="font-semibold">Integrity checks</h2>
              <p className="text-xs text-muted">{finalCheck ? 'For your current version.' : 'For all suggested changes together.'}</p>
              {validation && (
                <>
                  <div className="my-2" data-testid="verdict">
                    <Badge tone={validation.verdict === 'pass' ? 'good' : validation.verdict === 'fail' ? 'bad' : 'warn'}>
                      {validation.verdict === 'pass' ? 'No problems detected' : validation.verdict === 'fail' ? 'Meaning at risk' : 'Review needed'}
                    </Badge>
                  </div>
                  <ul className="space-y-1.5 text-sm">
                    {validation.checks.map((c) => (
                      <li key={c.name}>
                        <Badge tone={c.status === 'pass' ? 'good' : c.status === 'fail' ? 'bad' : 'warn'}>{c.status}</Badge>{' '}
                        <strong className="capitalize">{c.name}</strong>: <span className="text-muted">{c.detail}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-muted">{validation.note}</p>
                </>
              )}
            </Card>
            <Card>
              <h2 className="font-semibold">Writing diagnosis</h2>
              <div className="my-2 grid grid-cols-2 gap-2">
                <Stat label="Reading ease before" value={current.readability.before.flesch_reading_ease} />
                <Stat label="After all changes" value={current.readability.after.flesch_reading_ease} />
              </div>
              <ul className="max-h-64 space-y-2 overflow-y-auto text-sm">
                {current.findings.map((f, i) => (
                  <li key={i}>
                    <strong className="capitalize">{f.kind.replace(/-/g, ' ')}.</strong> {f.problem} <span className="text-muted">{f.suggestion}</span>
                  </li>
                ))}
                {!current.findings.length && <li className="text-muted">No structural patterns flagged.</li>}
              </ul>
              <p className="mt-3 text-sm">Borrowed material still needs a citation after rewording. <a className="text-accent underline" href="#/originality">Run an originality check</a>.</p>
            </Card>
          </div>
        </div>
      )}
    </>
  )
}
