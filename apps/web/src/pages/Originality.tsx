import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { DocumentInput } from '../components/DocumentInput'
import { ReportDownload } from '../components/ReportDownload'
import { useAutoRun } from '../lib/autorun'
import { Badge, Button, Card, Empty, Notice, PageTitle, Stat, type Tone } from '../components/ui'
import { api, fixOffsets, type Match, type SimilarityResult } from '../lib/api'
import { applyToHtml, htmlToText } from '../lib/doc'
import { importFile, MAX_CHARS } from '../lib/files'
import { ml } from '../lib/ml'
import { similarityReport } from '../lib/report'
import { useStore } from '../lib/store'
import { cosine } from '../lib/stats'
import { segment, splitSentences } from '../lib/text'

export const MATCH_TYPES: Record<string, { label: string; tone: Tone; mark: string }> = {
  'unattributed-exact': { label: 'Identical wording, no attribution', tone: 'bad', mark: 'hl-match' },
  'unattributed-close-paraphrase': { label: 'Close paraphrase, no attribution', tone: 'warn', mark: 'hl-para' },
  'uncited-quotation': { label: 'Quotation without citation', tone: 'warn', mark: 'hl-para' },
  'exact-match-cited': { label: 'Cited but not quoted', tone: 'warn', mark: 'hl-para' },
  'attributed-paraphrase': { label: 'Attributed paraphrase', tone: 'info', mark: 'hl-quote' },
  'direct-quotation': { label: 'Quoted and cited', tone: 'good', mark: 'hl-quote' },
  'common-expression': { label: 'Common expression', tone: 'info', mark: 'hl-quote' },
  'technical-terminology': { label: 'Technical terminology', tone: 'info', mark: 'hl-quote' },
  'bibliographic-reference': { label: 'Reference entry', tone: 'info', mark: 'hl-quote' },
  boilerplate: { label: 'Boilerplate', tone: 'info', mark: 'hl-quote' },
}

interface Semantic {
  start: number
  end: number
  sentence: string
  sourceSentence: string
  score: number
  title: string
  url: string
}

function citationFor(m: Match) {
  const surname = m.source.author && m.source.author !== 'Wikipedia contributors' ? m.source.author.split(',')[0].trim().split(' ').at(-1) : ''
  const who = surname || `“${m.source.title.slice(0, 60)}”`
  return `(${who}, ${m.source.published.slice(0, 4) || 'n.d.'})`
}

export default function Originality() {
  const store = useStore()
  const [live, setLive] = useState(store.settings.liveSearch)
  const [excludeQuotes, setExcludeQuotes] = useState(false)
  const [excludeBibliography, setExcludeBibliography] = useState(true)
  const [state, setState] = useState<{ busy?: string; error?: string }>({})
  const [result, setResult] = useState<SimilarityResult & { text: string }>()
  const [active, setActive] = useState(0)
  const [semantic, setSemantic] = useState<Semantic[]>()
  const [added, setAdded] = useState('')
  const current = result && result.text === store.text ? result : undefined

  async function run() {
    const text = store.text
    setState({ busy: live ? 'Comparing and searching public sources' : 'Comparing' })
    setSemantic(undefined)
    setAdded('')
    try {
      const data = await api<SimilarityResult>(
        '/v1/similarity/check',
        {
          text, live, exclude_quotes: excludeQuotes, exclude_bibliography: excludeBibliography,
          references: store.sources.filter((s) => s.text.trim()).map((s) => ({ ...s, title: s.title || 'Untitled reference' })),
        },
        { slow: () => setState({ busy: 'Still working. The free server may be waking up' }) },
      )
      setResult({ ...data, matches: fixOffsets(text, data.matches), text })
      setActive(0)
      setState({})
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  /** Meaning-level neighbours, computed on the device. Never counted as textual overlap. */
  async function semanticSearch() {
    if (!current) return
    const candidates = (current.semantic_candidates ?? []).flatMap((c) => c.sentences.map((s) => ({ text: s, title: c.source.title, url: c.source.url })))
    const mine = splitSentences(current.text).filter((s) => s.text.split(/\s+/).length >= 8).slice(0, 60)
    if (!candidates.length || !mine.length) return setSemantic([])
    const progress = (busy: string) => setState({ busy })
    try {
      progress('Loading the meaning model (about 23 MB on first use)')
      const vectors = await ml.embed([...mine.map((s) => s.text), ...candidates.map((c) => c.text)], progress)
      const found = mine.flatMap((s, i) => {
        if (current.matches.some((m) => s.start < m.end && s.end > m.start)) return []
        let best = -1
        let score = 0
        candidates.forEach((_, j) => {
          const v = cosine(vectors[i], vectors[mine.length + j])
          if (v > score) [score, best] = [v, j]
        })
        return score >= 0.72 ? [{ start: s.start, end: s.end, sentence: s.text, sourceSentence: candidates[best].text, score, title: candidates[best].title, url: candidates[best].url }] : []
      })
      setSemantic(found)
      setState({})
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  function addCitation(m: Match, quote: boolean) {
    if (!current) return
    const citation = ` ${citationFor(m)}`
    // the citation goes before the closing punctuation of the passage
    let end = m.end
    if (/[.!?]/.test(current.text[end - 1] ?? '')) end--
    const edits = quote
      ? [{ start: m.start, end: m.start, replacement: '“' }, { start: end, end, replacement: `”${citation}` }]
      : [{ start: end, end, replacement: citation }]
    store.saveSnapshot()
    const html = applyToHtml(store.html, edits)
    store.replaceHtml(html)
    setAdded(`Added ${citation.trim()} for “${m.source.title}”. Check the citation style your work requires and add a reference list entry.`)
    // the old result no longer lines up with the text
    setResult(undefined)
  }

  async function addFile(file?: File) {
    if (!file) return
    try {
      const text = htmlToText(await importFile(file)).slice(0, MAX_CHARS)
      store.setSources([...store.sources, { title: file.name, text, url: '', author: '' }])
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  useAutoRun(run)

  const marks = current?.matches.map((m, i) => ({ id: String(i), start: m.start, end: m.end })) ?? []

  return (
    <>
      <PageTitle title="Plagiarism checker">
        Find wording shared with available sources and see whether it is attributed. Similarity is evidence to review, not a verdict of plagiarism.
      </PageTitle>
      <DocumentInput label="Text to check" />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />Search public sources (sends short queries to Wikipedia, OpenAlex, Crossref, arXiv)</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={excludeQuotes} onChange={(e) => setExcludeQuotes(e.target.checked)} />Exclude quotations</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={excludeBibliography} onChange={(e) => setExcludeBibliography(e.target.checked)} />Exclude reference list</label>
          </div>
          <Button variant="primary" className="mt-3" busy={!!state.busy} disabled={!store.text.trim() || store.text.length > MAX_CHARS} onClick={run}>
            Check for plagiarism
          </Button>
        </Card>
        <Card>
          <h2 className="text-sm font-semibold">Your reference texts</h2>
          <p className="text-xs text-muted">Compared for this session only; not stored.</p>
          {store.sources.map((s, i) => (
            <div key={i} className="mt-2 space-y-1 rounded-lg bg-sunken p-2">
              <div className="flex gap-1">
                <input aria-label="Reference title" placeholder="Title" value={s.title} onChange={(e) => store.setSources(store.sources.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className="min-w-0 grow rounded border border-line bg-surface px-2 py-1 text-sm" />
                <Button variant="ghost" aria-label="Remove reference" onClick={() => store.setSources(store.sources.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>
              </div>
              <textarea aria-label="Reference text" placeholder="Paste the source text" rows={3} value={s.text} maxLength={MAX_CHARS} onChange={(e) => store.setSources(store.sources.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} className="w-full rounded border border-line bg-surface px-2 py-1 text-sm" />
            </div>
          ))}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button disabled={store.sources.length >= 10} onClick={() => store.setSources([...store.sources, { title: '', text: '', url: '', author: '' }])}><Plus className="size-4" aria-hidden />Add text</Button>
            <label className="cursor-pointer rounded-lg border border-line px-3 py-2 text-sm hover:bg-sunken">
              Add file
              <input type="file" accept=".docx,.pdf,.txt,.md" className="sr-only" onChange={(e) => { void addFile(e.target.files?.[0]); e.target.value = '' }} />
            </label>
          </div>
        </Card>
      </div>

      <div className="mt-4 space-y-3">
        {state.busy && <Notice>{state.busy}…</Notice>}
        {state.error && <Notice tone="bad">{state.error}</Notice>}
        {added && <Notice tone="good">{added}</Notice>}
        {result && !current && <Notice tone="warn">The document changed since this check. Run it again.</Notice>}
      </div>

      {current && (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="similarity-summary">
            <Stat label="Textual overlap" value={`${current.summary.textual_overlap_percent}%`} />
            <Stat label="Paraphrase candidates" value={`${current.summary.paraphrase_candidate_percent}%`} />
            <Stat label="Needs attention" value={`${current.summary.needs_attention_percent}%`} hint="Overlap that is not a quotation, reference, common phrase or terminology" />
            <Stat label="Sources matched / compared" value={`${current.summary.sources_matched} / ${current.summary.sources_compared}`} />
          </div>
          <Notice>
            {current.coverage?.statement} Indexed corpus: {current.coverage?.indexed_corpus_documents} documents.{' '}
            {Object.entries(current.coverage?.providers ?? {}).map(([name, s]) => (
              <span key={name} className="mr-2">{name}: {s.results} results{s.failed ? ` (${s.failed} failed: ${s.error})` : ''}.</span>
            ))}
          </Notice>

          <ReportDownload filename="verity-plagiarism-report" build={() => similarityReport(current, MATCH_TYPES)} />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <h2 className="mb-2 text-sm font-semibold text-muted">Your document</h2>
              <div className="max-h-[36rem] overflow-y-auto whitespace-pre-wrap font-serif text-lg leading-8">
                {segment(current.text, marks).map((part, i) =>
                  part.id ? (
                    <span key={i} role="button" tabIndex={0} onClick={() => setActive(Number(part.id))} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setActive(Number(part.id)))} className={`cursor-pointer ${MATCH_TYPES[current.matches[+part.id].type]?.mark} ${+part.id === active ? 'hl-active' : ''}`}>{part.text}</span>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
              </div>
            </Card>
            <div className="max-h-[40rem] space-y-3 overflow-y-auto" data-testid="matches">
              {!current.matches.length && <Empty title="No matching passages found">That only covers the sources listed above. It does not prove originality.</Empty>}
              {current.matches.map((m, i) => (
                <Card key={i} className={i === active ? 'ring-2 ring-accent' : ''}>
                  <button type="button" className="w-full text-left" onClick={() => setActive(i)}>
                    <Badge tone={MATCH_TYPES[m.type]?.tone}>{MATCH_TYPES[m.type]?.label ?? m.type}</Badge>
                    <p className="mt-2 text-sm">{m.explanation} <strong>{m.recommendation}</strong></p>
                  </button>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg bg-sunken p-2 text-sm"><div className="text-xs text-muted">Your text (characters {m.start} to {m.end})</div><span className="font-serif">{m.passage}</span></div>
                    <div className="rounded-lg bg-sunken p-2 text-sm"><div className="text-xs text-muted">Source text</div><span className="font-serif">{m.source_passage}</span></div>
                  </div>
                  <p className="mt-2 text-sm">
                    {m.source.url ? <a href={m.source.url} target="_blank" rel="noreferrer noopener" className="font-medium text-accent underline">{m.source.title}</a> : <strong>{m.source.title}</strong>}
                  </p>
                  <p className="text-xs text-muted">
                    {[m.source.author, m.source.published, m.source.collection, m.source.licence, m.source.retrieved_at && `retrieved ${m.source.retrieved_at}`].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-xs text-muted">
                    {m.alignment === 'paraphrase' ? `Vocabulary overlap ${Math.round(m.similarity * 100)}% (candidate, not verified copying)` : `${m.alignment} match, ${m.matched_tokens} words, ${Math.round(m.similarity * 100)}% identical`} · found via {m.discovery}
                  </p>
                  {m.also_in && <p className="text-xs text-muted">Also appears in: {m.also_in.map((a) => a.title).join(', ')}</p>}
                  {!m.attribution.cited && m.type !== 'bibliographic-reference' && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {!m.attribution.quoted && <Button variant="primary" onClick={() => addCitation(m, true)}>Quote and cite</Button>}
                      <Button onClick={() => addCitation(m, false)}>Add citation</Button>
                      <a href="#/humanize?goal=paraphrase" className="rounded-lg px-3 py-2 text-sm text-muted underline">Paraphrase (keep the citation)</a>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </div>

          {current.sources.length > 0 && (
            <Card>
              <h2 className="font-semibold">Sources</h2>
              <ul className="mt-2 divide-y divide-line text-sm">
                {current.sources.map((s) => (
                  <li key={s.key} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>{s.url ? <a className="text-accent underline" href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a> : s.title} <span className="text-muted">({s.collection})</span></span>
                    <span className="text-muted">{s.matches} passages, {s.matched_tokens} matched words</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="font-semibold">Similar meaning</h2>
            <p className="text-sm text-muted">Finds sentences that say something alike in different words. Relatedness is not copying.</p>
            <Button className="mt-2" onClick={semanticSearch} disabled={!!state.busy}>Run meaning comparison on this device</Button>
            {semantic && !semantic.length && <p className="mt-2 text-sm text-muted">No further semantic candidates.</p>}
            <ul className="mt-2 space-y-2">
              {semantic?.map((s) => (
                <li key={s.start} className="rounded-lg bg-sunken p-2.5 text-sm">
                  <Badge>semantic candidate · {s.score.toFixed(2)}</Badge>
                  <p className="mt-1 font-serif">{s.sentence}</p>
                  <p className="text-muted">Resembles: “{s.sourceSentence}” in <a className="underline" href={s.url || undefined} target="_blank" rel="noreferrer noopener">{s.title}</a></p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </>
  )
}
