import { diffWordsWithSpace } from 'diff'
import { useState } from 'react'
import { Badge, Button, Card, Notice, PageTitle, Stat } from '../components/ui'
import { api, fixOffsets, type SimilarityResult } from '../lib/api'
import { MAX_CHARS } from '../lib/files'
import { useStore } from '../lib/store'
import { segment } from '../lib/text'

export default function Compare() {
  const store = useStore()
  const [a, setA] = useState(store.text)
  const [b, setB] = useState('')
  const [mode, setMode] = useState<'matches' | 'diff'>('matches')
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({})
  const [result, setResult] = useState<SimilarityResult & { a: string; b: string }>()

  async function run() {
    setState({ busy: true })
    try {
      const data = await api<SimilarityResult>('/v1/documents/compare', { document: a, reference: b })
      setResult({ ...data, matches: fixOffsets(a, data.matches), a, b })
      setState({})
    } catch (e) {
      setState({ error: (e as Error).message })
    }
  }

  return (
    <>
      <PageTitle title="Document comparison">Compare two texts: shared passages with character positions, or a word-by-word difference.</PageTitle>
      <div className="grid gap-4 md:grid-cols-2">
        {([['Document A', a, setA], ['Document B', b, setB]] as const).map(([label, value, set]) => (
          <label key={label} className="block text-sm font-semibold">
            {label}
            <textarea value={value} onChange={(e) => set(e.target.value)} maxLength={MAX_CHARS} rows={10} className="mt-1 w-full rounded-xl border border-line bg-surface p-3 font-serif text-base font-normal" />
          </label>
        ))}
      </div>
      <Button variant="primary" className="mt-3" busy={state.busy} disabled={!a.trim() || !b.trim()} onClick={run}>Compare documents</Button>
      {state.error && <div className="mt-3"><Notice tone="bad">{state.error}</Notice></div>}

      {result && result.a === a && result.b === b && (
        <div className="mt-4 space-y-3" data-testid="comparison">
          <div className="grid grid-cols-3 gap-2">
            <Stat label="Of A found in B" value={`${result.summary.textual_overlap_percent}%`} />
            <Stat label="Paraphrase candidates" value={`${result.summary.paraphrase_candidate_percent}%`} />
            <Stat label="Shared passages" value={result.matches.length} />
          </div>
          <div className="flex gap-2">
            <Button variant={mode === 'matches' ? 'primary' : 'secondary'} onClick={() => setMode('matches')}>Shared passages</Button>
            <Button variant={mode === 'diff' ? 'primary' : 'secondary'} onClick={() => setMode('diff')}>Word differences</Button>
          </div>
          {mode === 'diff' ? (
            <Card>
              <div className="whitespace-pre-wrap font-serif leading-8">
                {diffWordsWithSpace(a, b).map((p, i) => (p.added ? <ins key={i} className="diff">{p.value}</ins> : p.removed ? <del key={i} className="diff">{p.value}</del> : <span key={i}>{p.value}</span>))}
              </div>
            </Card>
          ) : (
            <>
              <Card>
                <div className="whitespace-pre-wrap font-serif leading-8">
                  {segment(a, result.matches.map((m, i) => ({ start: m.start, end: m.end, id: String(i + 1) }))).map((p, i) =>
                    p.id ? <mark key={i} className="hl-match text-ink">{p.text}<sup>{p.id}</sup></mark> : <span key={i}>{p.text}</span>,
                  )}
                </div>
              </Card>
              {result.matches.map((m, i) => (
                <Card key={i}>
                  <Badge tone="warn">{i + 1} · {m.alignment} · {Math.round(m.similarity * 100)}%</Badge>
                  <p className="mt-1 font-serif">In B: “{m.source_passage}”</p>
                </Card>
              ))}
            </>
          )}
        </div>
      )}
    </>
  )
}
