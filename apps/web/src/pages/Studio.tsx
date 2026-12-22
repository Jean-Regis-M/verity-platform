import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Card, Empty, Notice, PageTitle, Select, Stat, type Tone } from '../components/ui'
import { api, type Intelligence } from '../lib/api'

const TABS = [['overview', 'Overview'], ['models', 'Model registry'], ['updates', 'Updates'], ['health', 'Source health']] as const
type Tab = (typeof TABS)[number][0]

const CATEGORY: Record<string, Tone> = { verified: 'good', research: 'info', experimental: 'warn', unknown: 'bad' }
const STATUS: Record<string, Tone> = { pending: 'warn', approved: 'good', rejected: 'info' }
const KINDS: Record<string, string> = {
  'model-discovered': 'New model',
  'model-changed': 'Model update',
  'identifier-observed': 'New model name',
  'security-advisory': 'Security advisory',
  publication: 'Publication',
  dataset: 'Dataset',
  model: 'Model',
  'model-family': 'Model family',
  'agent-application': 'Agent application',
  'inference-provider': 'Inference provider',
}

// addresses come from outside sources, so only https ones become links
function External({ href, children }: { href: string; children: React.ReactNode }) {
  return href.startsWith('https://') ? (
    <a className="text-accent underline" href={href} target="_blank" rel="noreferrer noopener">{children}</a>
  ) : (
    <span>{children}</span>
  )
}

const day = (value: string) => value.slice(0, 10) || 'never'

export default function Studio() {
  const [data, setData] = useState<Intelligence>()
  const [error, setError] = useState('')
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [tab, setTab] = useState<Tab>('overview')
  const [kind, setKind] = useState('all')

  useEffect(() => {
    const abort = new AbortController()
    setError('')
    api<Intelligence>('/v1/intelligence', undefined, { signal: abort.signal, slow: () => setSlow(true) })
      .then(setData)
      .catch((e: Error) => !abort.signal.aborted && setError(e.message))
    return () => abort.abort()
  }, [attempt])

  const updates = data?.updates.filter((u) => kind === 'all' || u.kind === kind) ?? []

  return (
    <>
      <PageTitle title="Intelligence studio">
        What VERITY knows about AI models, where that knowledge came from, and what is waiting for a person to review.
      </PageTitle>

      {error && (
        <Notice tone="bad">
          {error} <Button className="ml-2" onClick={() => setAttempt(attempt + 1)}>Try again</Button>
        </Notice>
      )}
      {!data && !error && <Notice>{slow ? 'The free server is waking up' : 'Loading'}…</Notice>}

      {data && (
        <>
          <div role="tablist" aria-label="Studio sections" className="mb-4 flex flex-wrap gap-1 border-b border-line">
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === id ? 'border-accent font-semibold text-accent' : 'border-transparent text-muted hover:text-ink'}`}>
                {label}
              </button>
            ))}
          </div>

          <div role="tabpanel" className="space-y-4">
            {tab === 'overview' && (
              <>
                <Notice tone={data.readiness.calibrated_for_academic_writing ? 'good' : 'warn'}>
                  <strong>AI-detector readiness: stage {data.readiness.stage}.</strong> {data.readiness.statement}
                  {data.readiness.failed_criteria.length > 0 && ` Criteria not met: ${data.readiness.failed_criteria.join(', ')}.`}
                </Notice>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Stat label="Registry entries" value={data.registry.length} />
                  <Stat label="Waiting for review" value={data.metrics.pending} />
                  <Stat label="Successful source checks" value={data.metrics.monitoring_success_rate === null ? '–' : `${(data.metrics.monitoring_success_rate * 100).toFixed(0)}%`} />
                  <Stat label="Last monitoring run" value={day(data.metrics.last_run)} />
                </div>
                <Card>
                  <h2 className="font-semibold">Analyse a document</h2>
                  <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                    <Link className="text-accent underline" to="/paper">Research paper analyzer and revision verification</Link>
                    <Link className="text-accent underline" to="/analysis">AI-content detector</Link>
                    <Link className="text-accent underline" to="/originality">Similarity and sources</Link>
                    <Link className="text-accent underline" to="/methodology">Measured error rates</Link>
                  </p>
                </Card>
              </>
            )}

            {tab === 'models' && (
              <>
                <p className="text-sm text-muted">
                  “Verified” means the official page or repository was read on the date shown. It says nothing about quality, and VERITY cannot tell
                  which of these produced a given text.
                </p>
                <div className="grid gap-3 md:grid-cols-2">
                  {data.registry.map((m) => (
                    <Card key={m.key}>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-serif text-lg font-semibold">{m.public_name}</h2>
                        <Badge tone={CATEGORY[m.category]}>{m.category}</Badge>
                        {m.status === 'in-use' && <Badge>used by VERITY</Badge>}
                      </div>
                      <p className="text-sm text-muted">{m.provider} · {KINDS[m.kind]} · checked {day(m.last_verified)}</p>
                      <dl className="mt-2 grid grid-cols-[7rem_1fr] gap-x-2 text-sm">
                        {m.model_id && <><dt className="text-muted">Licence</dt><dd>{m.license || 'not declared'}</dd></>}
                        {m.revision && <><dt className="text-muted">Revision</dt><dd className="font-mono">{m.revision.slice(0, 12)}</dd></>}
                        {m.model_id && <><dt className="text-muted">Detection test</dt><dd>{m.detection_evaluation}</dd></>}
                      </dl>
                      {m.identifiers_observed.length > 0 && (
                        <details className="mt-2 text-sm">
                          <summary className="cursor-pointer">{m.identifiers_observed.length} model names printed on the page</summary>
                          <p className="mt-1 break-words font-mono text-xs text-muted">{m.identifiers_observed.join(', ')}</p>
                        </details>
                      )}
                      {m.limitations.map((l) => <p key={l} className="mt-1 text-sm text-warn">{l}</p>)}
                      <p className="mt-2 text-sm">
                        <External href={m.model_card_url || m.documentation_url}>{m.model_id ? 'Model card' : 'Documentation'}</External>
                      </p>
                    </Card>
                  ))}
                </div>
              </>
            )}

            {tab === 'updates' && (
              <>
                <p className="text-sm text-muted">Found by scheduled monitoring. Nothing here changes VERITY until a maintainer approves it, and no detector is replaced this way.</p>
                <Select label="Type" value={kind} onChange={setKind}
                  options={[['all', 'All'], ...[...new Set(data.updates.map((u) => u.kind))].map((k): [string, string] => [k, KINDS[k] ?? k])]} />
                {updates.length === 0 && (
                  <Empty title="Nothing to review">
                    The first run records what already exists. Later runs list only what is new or has changed since.
                  </Empty>
                )}
                <ul className="space-y-2">
                  {updates.map((u) => (
                    <li key={u.id}>
                      <Card>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>{KINDS[u.kind] ?? u.kind}</Badge>
                          <Badge tone={STATUS[u.status]}>{u.status}</Badge>
                        </div>
                        <p className="mt-1 break-words"><External href={u.url}>{u.title}</External></p>
                        <p className="text-xs text-muted">Retrieved {day(u.retrieved_at)} · review id <span className="font-mono">{u.id}</span></p>
                        {u.detail.gates && (
                          <p className="mt-1 text-sm text-muted">
                            Checks failed: {u.detail.gates.filter((g) => g.result === 'fail').map((g) => g.gate).join(', ') || 'none'} ·
                            not run: {u.detail.gates.filter((g) => g.result === 'not run').length}
                          </p>
                        )}
                      </Card>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {tab === 'health' && (
              <Card>
                <p className="text-sm text-muted">
                  {data.metrics.failing_sources} failing, {data.metrics.dead_letter_sources} paused after repeated failures, over {data.metrics.runs} recorded runs.
                </p>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="text-muted"><tr><th className="py-1 pr-3 font-medium">Source</th><th className="pr-3 font-medium">Last success</th><th className="font-medium">State</th></tr></thead>
                    <tbody>
                      {data.sources.map((s) => (
                        <tr key={s.name} className="border-t border-line">
                          <td className="py-1 pr-3">{s.name}</td>
                          <td className="pr-3 tabular-nums">{day(s.last_success)}</td>
                          <td>{s.failures ? <span className="text-bad">{s.error} ({s.failures} in a row)</span> : <span className="text-good">OK</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </>
      )}
    </>
  )
}
